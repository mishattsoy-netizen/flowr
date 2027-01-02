import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * `.flowr/.env` — secrets only (API keys, MCP token). Settings never live here;
 * they are in flowr.yaml. Values are never logged and the API layer only ever
 * returns key names (+ maskKey's last4), never raw values.
 */

export const KNOWN_KEY_NAMES = [
  'OPENROUTER_API_KEY',
  'GEMINI_API_KEY',
  'BRAVE_SEARCH_API_KEY',
  'EXA_API_KEY',
  'TAVILY_API_KEY',
  'FIRECRAWL_API_KEY',
  'MCP_TOKEN',
  'TELEGRAM_BOT_TOKEN',
  // Cloudflare connector (Plugins → Connectors): the API token. Account id + project
  // name are non-secret and live in .flowr/connectors.json.
  'CLOUDFLARE_API_TOKEN',
] as const;

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LINE_RE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;

function envFile(vaultDir: string): string {
  return path.join(path.resolve(vaultDir), '.flowr', '.env');
}

function parseValue(raw: string): string {
  const v = raw.trim();
  if (v.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(v);
      if (typeof parsed === 'string') return parsed;
    } catch {
      // not valid JSON — fall through to raw
    }
  }
  if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) return v.slice(1, -1);
  return v;
}

export function parseEnvFile(raw: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = LINE_RE.exec(line);
    if (!m) continue;
    env[m[1]] = parseValue(m[2]);
  }
  return env;
}

function formatValue(value: string): string {
  return value === '' || /[\s#"'\\]/.test(value) ? JSON.stringify(value) : value;
}

function writeEnvFile(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows: chmod is a no-op for the POSIX bits
  }
}

function readRaw(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Read all keys. Callers must never log the result. */
export function readEnv(vaultDir: string): Record<string, string> {
  const raw = readRaw(envFile(vaultDir));
  return raw === null ? {} : parseEnvFile(raw);
}

/** Set (or add) a key in place, preserving comments and the order of other lines. */
export function setEnvKey(vaultDir: string, name: string, value: string): void {
  if (!KEY_RE.test(name)) throw new Error(`invalid env key: ${name}`);
  const file = envFile(vaultDir);
  const raw = readRaw(file);
  const lines = raw === null ? [] : raw.replace(/\r\n/g, '\n').split('\n');
  const entry = `${name}=${formatValue(value)}`;

  const idx = lines.findIndex((line) => {
    const m = LINE_RE.exec(line);
    return m !== null && m[1] === name;
  });
  if (idx !== -1) lines[idx] = entry;
  else {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.push(entry);
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  writeEnvFile(file, lines.length ? lines.join('\n') + '\n' : '');
}

/** Remove a key; a missing key or missing file is a no-op. */
export function clearEnvKey(vaultDir: string, name: string): void {
  const file = envFile(vaultDir);
  const raw = readRaw(file);
  if (raw === null) return;
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const kept = lines.filter((line) => {
    const m = LINE_RE.exec(line);
    return !(m !== null && m[1] === name);
  });
  if (kept.length === lines.length) return;
  while (kept.length && kept[kept.length - 1] === '') kept.pop();
  writeEnvFile(file, kept.length ? kept.join('\n') + '\n' : '');
}

/** Never show a full key: only the last 4 characters (empty for very short values). */
export function maskKey(value: string): { last4: string } {
  return { last4: value.length > 4 ? value.slice(-4) : '' };
}
