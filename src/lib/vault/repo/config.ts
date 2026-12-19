import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { FlowrConfig } from '../schemas';
import { deepMerge, readText, type RepoContext } from './util';

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

function parseEnv(raw: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (value.startsWith('"')) {
      try {
        value = JSON.parse(value) as string;
      } catch {
        // keep raw value if it isn't valid JSON
      }
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function formatEnvValue(value: string): string {
  return /[\s#"'\\]/.test(value) || value === '' ? JSON.stringify(value) : value;
}

function serializeEnv(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([k, v]) => `${k}=${formatEnvValue(v)}`)
    .join('\n') + '\n';
}

/** flowr.yaml (settings, never secrets) and .flowr/.env (secrets only). */
export function configOps(ctx: RepoContext) {
  async function getConfig(): Promise<FlowrConfig> {
    const raw = await readText(ctx, 'flowr.yaml');
    if (raw === null) return FlowrConfig.parse({ version: 1 });
    return FlowrConfig.parse(parseYaml(raw) ?? { version: 1 });
  }

  /** Deep-merge a patch into flowr.yaml. Undefined keys in the patch are ignored. */
  async function updateConfig(patch: Record<string, unknown>): Promise<FlowrConfig> {
    const clean = deepMerge({}, patch) as Record<string, unknown>;
    const raw = await readText(ctx, 'flowr.yaml');
    const current = raw === null ? { version: 1 } : ((parseYaml(raw) ?? { version: 1 }) as Record<string, unknown>);
    const merged = FlowrConfig.parse(deepMerge(current, clean));
    await ctx.writer.write('flowr.yaml', stringifyYaml(merged, { lineWidth: 0 }));
    return merged;
  }

  async function readEnv(): Promise<Record<string, string>> {
    const raw = await readText(ctx, '.flowr/.env');
    return raw === null ? {} : parseEnv(raw);
  }

  async function getEnvKeys(): Promise<string[]> {
    return Object.keys(await readEnv());
  }

  async function setEnvKey(name: string, value: string): Promise<void> {
    if (!ENV_KEY.test(name)) throw new Error(`invalid env key: ${name}`);
    const env = await readEnv();
    env[name] = value;
    await ctx.writer.write('.flowr/.env', serializeEnv(env));
  }

  async function clearEnvKey(name: string): Promise<void> {
    const env = await readEnv();
    if (!(name in env)) return;
    delete env[name];
    await ctx.writer.write('.flowr/.env', Object.keys(env).length ? serializeEnv(env) : '');
  }

  return { getConfig, updateConfig, getEnvKeys, setEnvKey, clearEnvKey };
}

export type ConfigOps = ReturnType<typeof configOps>;
