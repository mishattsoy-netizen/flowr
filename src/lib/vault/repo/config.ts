import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { FlowrConfig } from '../schemas';
import { clearEnvKey as envClear, readEnv as envRead, setEnvKey as envSet } from '../env';
import { backupContent } from '../backups';
import { clearReliabilityKey, patchReliabilityState } from '../reliabilityState';
import { deepMerge, readText, type RepoContext } from './util';

async function recordConfigIssue(ctx: RepoContext, raw: string, err: unknown): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  const backup = await backupContent(
    ctx.vaultDir,
    'config',
    `flowr.yaml.broken-${Date.now()}.yaml`,
    raw,
  ).catch(() => null);
  patchReliabilityState(ctx.vaultDir, {
    configIssue: {
      at: new Date().toISOString(),
      message: message.slice(0, 400),
      ...(backup ? { backup } : {}),
    },
  });
}

function parseRawConfig(raw: string): Record<string, unknown> {
  const yaml = parseYaml(raw) ?? { version: 1 };
  if (!yaml || typeof yaml !== 'object' || Array.isArray(yaml)) {
    throw new Error('flowr.yaml must be a mapping of settings.');
  }
  return yaml as Record<string, unknown>;
}

/** flowr.yaml (settings, never secrets) and .flowr/.env (secrets only — see ../env.ts). */
export function configOps(ctx: RepoContext) {
  async function getConfig(): Promise<FlowrConfig> {
    const raw = await readText(ctx, 'flowr.yaml');
    if (raw === null) return FlowrConfig.parse({ version: 1 });
    try {
      const parsed = FlowrConfig.parse(parseRawConfig(raw));
      // A previous broken config was repaired (possibly externally) — clear the warning marker.
      clearReliabilityKey(ctx.vaultDir, 'configIssue');
      return parsed;
    } catch (err) {
      // Never let one bad YAML file brick the app: snapshot it, report via health, fall back to defaults.
      await recordConfigIssue(ctx, raw, err);
      return FlowrConfig.parse({ version: 1 });
    }
  }

  /** Deep-merge a patch into flowr.yaml. Undefined keys in the patch are ignored. */
  async function updateConfig(patch: Record<string, unknown>, opts?: { replace?: string[] }): Promise<FlowrConfig> {
    const clean = deepMerge({}, patch) as Record<string, unknown>;
    const raw = await readText(ctx, 'flowr.yaml');
    let current: Record<string, unknown> = { version: 1 };
    if (raw !== null) {
      try {
        current = parseRawConfig(raw);
      } catch (err) {
        await recordConfigIssue(ctx, raw, err);
        current = { version: 1 };
      }
    }
    const nextRaw = deepMerge(current, clean) as Record<string, unknown>;
    // Some sections are maps whose keys can be deleted (model_capabilities overrides); replace
    // those maps wholesale when the caller asks instead of deep-merging stale keys forever.
    for (const key of opts?.replace ?? []) {
      if (key in clean) nextRaw[key] = clean[key];
    }
    const merged = FlowrConfig.parse(nextRaw);
    await ctx.writer.write('flowr.yaml', stringifyYaml(merged, { lineWidth: 0 }));
    clearReliabilityKey(ctx.vaultDir, 'configIssue');
    return merged;
  }

  async function getEnvKeys(): Promise<string[]> {
    return Object.keys(envRead(ctx.vaultDir));
  }

  async function setEnvKey(name: string, value: string): Promise<void> {
    envSet(ctx.vaultDir, name, value);
  }

  async function clearEnvKey(name: string): Promise<void> {
    envClear(ctx.vaultDir, name);
  }

  return { getConfig, updateConfig, getEnvKeys, setEnvKey, clearEnvKey };
}

export type ConfigOps = ReturnType<typeof configOps>;
