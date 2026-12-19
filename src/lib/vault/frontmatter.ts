import type { z } from 'zod';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

/**
 * Markdown + YAML frontmatter for the vault.
 *
 * The frontmatter fence is recognized ONLY at the very start of the file, so a
 * `---` divider inside the body can never be mistaken for it. Callers split
 * frontmatter before parsing the body (see noteFormat.ts).
 */

export interface ParsedFile<T> {
  data: T;
  body: string;
  raw: string;
}

export class VaultParseError extends Error {
  readonly file?: string;
  readonly reason: string;

  constructor(reason: string, file?: string, cause?: unknown) {
    super(file ? `${file}: ${reason}` : reason, cause === undefined ? undefined : { cause });
    this.name = 'VaultParseError';
    this.file = file;
    this.reason = reason;
  }
}

// `---\n` + optional YAML lines + `---` at line start (BOM and CRLF tolerated)
const FENCE = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function parseMd<T>(raw: string, schema: z.ZodType<T>, file?: string): ParsedFile<T> {
  const match = FENCE.exec(raw);
  if (!match) throw new VaultParseError('missing frontmatter fence', file);

  const fmText = match[1] ?? '';
  const body = raw.slice(match[0].length).replace(/^(?:\r?\n)+/, '').replace(/\r\n/g, '\n');

  let rawData: unknown;
  try {
    rawData = parseYaml(fmText) ?? {};
  } catch (err) {
    const detail = err instanceof Error ? err.message.split('\n')[0] : String(err);
    throw new VaultParseError(`invalid YAML: ${detail}`, file, err);
  }

  if (rawData === null || typeof rawData !== 'object' || Array.isArray(rawData)) {
    throw new VaultParseError('frontmatter is not a mapping', file);
  }

  const result = schema.safeParse(rawData);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new VaultParseError(`invalid frontmatter: ${issues}`, file, result.error);
  }

  return { data: result.data, body, raw };
}

export function serializeMd<T>(data: T, body: string): string {
  const fm = stringifyYaml(stripUndefined(data), { lineWidth: 0 }).trimEnd();
  const trimmed = body.trimEnd();
  return `---\n${fm}\n---\n` + (trimmed ? `\n${trimmed}\n` : '\n');
}

/** Drop `undefined` keys so the YAML output stays clean and stable. */
function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out;
  }
  return value;
}
