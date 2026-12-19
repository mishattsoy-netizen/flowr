import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { FlowrConfig } from '../schemas';
import { clearEnvKey as envClear, readEnv as envRead, setEnvKey as envSet } from '../env';
import { deepMerge, readText, type RepoContext } from './util';

/** flowr.yaml (settings, never secrets) and .flowr/.env (secrets only — see ../env.ts). */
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
