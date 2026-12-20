import { getVault, type VaultService } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import { probeLocalProvider, type LocalProbeResult } from '@/lib/local/providers';
import { PROVIDER_KEY_SET, readKeyStates, type KeyState, type ProviderKeyName } from '@/lib/local/providerKeys';
import type { FlowrConfig } from '@/lib/vault/schemas';

export const dynamic = 'force-dynamic';

interface LocalState {
  vaultPath: string;
  model: FlowrConfig['model'];
  web: FlowrConfig['web'];
  localUrls: FlowrConfig['local'];
  agent: { auto_compress_at: number; preset: 'light' | 'default' | 'max'; overrides: Record<string, unknown> };
  shell: FlowrConfig['shell'];
  ui: FlowrConfig['ui'];
  local: { ollama: LocalProbeResult; lmstudio: LocalProbeResult };
  keys: Record<ProviderKeyName, KeyState>;
}

async function buildState(svc: VaultService): Promise<LocalState> {
  const config = await svc.repo.getConfig();
  const [ollama, lmstudio] = await Promise.all([
    probeLocalProvider('ollama', config.local.ollama_url),
    probeLocalProvider('lmstudio', config.local.lmstudio_url),
  ]);
  return {
    vaultPath: svc.vaultDir,
    model: config.model,
    web: config.web,
    localUrls: config.local,
    agent: { auto_compress_at: config.agent.auto_compress_at, preset: config.agent.preset, overrides: config.agent.overrides },
    shell: config.shell,
    ui: config.ui,
    local: { ollama, lmstudio },
    keys: readKeyStates(svc.vaultDir),
  };
}

/** GET /api/local/config — settings + masked key states + local server probes. Never returns raw keys. */
export async function GET(): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    return ok(await buildState(svc));
  } catch (err) {
    return fromError(err);
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Auto-compress defaults per preset (mirrors src/lib/agent/presets.ts). */
const AGENT_PRESET_DEFAULTS = { light: 0.75, default: 0.9, max: 0.85 } as const;

/** PUT /api/local/config — patch flowr.yaml sections { model?, web?, local? }. */
export async function PUT(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<{ model?: unknown; web?: unknown; local?: unknown; agent?: unknown; shell?: unknown; ui?: unknown }>(req);
    const patch: Record<string, unknown> = {};
    if (isObject(body.model)) patch.model = body.model;
    if (isObject(body.web)) patch.web = body.web;
    if (isObject(body.local)) patch.local = body.local;
    if (isObject(body.agent)) {
      const nextAgent: Record<string, unknown> = {};
      if (body.agent.preset === 'light' || body.agent.preset === 'default' || body.agent.preset === 'max') {
        nextAgent.preset = body.agent.preset;
        // Selecting a preset expands its defaults into flowr.yaml (auto-compress included).
        nextAgent.auto_compress_at = AGENT_PRESET_DEFAULTS[body.agent.preset];
      }
      if (typeof body.agent.auto_compress_at === 'number' && Number.isFinite(body.agent.auto_compress_at)) {
        const v = Math.min(0.95, Math.max(0.7, body.agent.auto_compress_at));
        nextAgent.auto_compress_at = Math.round(v * 100) / 100;
      }
      if (isObject(body.agent.overrides)) nextAgent.overrides = body.agent.overrides;
      if (Object.keys(nextAgent).length > 0) patch.agent = nextAgent;
    }
    if (isObject(body.shell)) {
      const nextShell: Record<string, unknown> = {};
      if (body.shell.mode === 'ask' || body.shell.mode === 'allowlist' || body.shell.mode === 'auto') {
        nextShell.mode = body.shell.mode;
      } else if (body.shell.mode !== undefined) {
        return fail(400, 'shell.mode must be ask, allowlist or auto.');
      }
      for (const key of ['allow', 'deny'] as const) {
        if (body.shell[key] === undefined) continue;
        const raw = body.shell[key];
        if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string')) {
          return fail(400, `shell.${key} must be an array of strings.`);
        }
        const clean = [
          ...new Set(
            (raw as string[])
              .map((x) => x.trim().replace(/\s+/g, ' '))
              .map((x) => (key === 'allow' ? x.toLowerCase() : x))
              .filter((x) => x.length > 0 && x.length <= 200),
          ),
        ].slice(0, 100);
        nextShell[key] = clean;
      }
      if (body.shell.timeout_s !== undefined) {
        if (typeof body.shell.timeout_s !== 'number' || !Number.isFinite(body.shell.timeout_s)) {
          return fail(400, 'shell.timeout_s must be a number.');
        }
        nextShell.timeout_s = Math.min(600, Math.max(1, Math.round(body.shell.timeout_s)));
      }
      if (Object.keys(nextShell).length > 0) patch.shell = nextShell;
    }
    if (isObject(body.ui) && isObject(body.ui.chat)) {
      const chat = body.ui.chat;
      const next: Record<string, unknown> = {};
      if (typeof chat.show_thinking === 'boolean') next.show_thinking = chat.show_thinking;
      if (chat.tool_display === 'compact' || chat.tool_display === 'extended') next.tool_display = chat.tool_display;
      if (chat.process_after === 'show' || chat.process_after === 'collapse' || chat.process_after === 'hide') next.process_after = chat.process_after;
      if (chat.context_bar === 'linear' || chat.context_bar === 'circle' || chat.context_bar === 'percent') next.context_bar = chat.context_bar;
      if (Object.keys(next).length > 0) patch.ui = { chat: next };
    }
    if (Object.keys(patch).length === 0) return fail(400, 'nothing to update');
    const config = await svc.repo.updateConfig(patch);
    return ok({
      model: config.model,
      web: config.web,
      localUrls: config.local,
      agent: { auto_compress_at: config.agent.auto_compress_at, preset: config.agent.preset, overrides: config.agent.overrides },
      shell: config.shell,
      ui: config.ui,
    });
  } catch (err) {
    return fromError(err);
  }
}

/** POST /api/local/config — set/clear keys in .flowr/.env; answers with masked key states only. */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<{ setKeys?: unknown; clearKeys?: unknown }>(req);
    const setKeys = isObject(body.setKeys) ? body.setKeys : {};
    const clearKeys = Array.isArray(body.clearKeys) ? body.clearKeys : [];

    for (const name of [...Object.keys(setKeys), ...clearKeys.map(String)]) {
      if (!PROVIDER_KEY_SET.has(name)) return fail(400, `unknown key: ${name}`);
    }
    const toSet: Array<[ProviderKeyName, string]> = [];
    for (const [name, raw] of Object.entries(setKeys)) {
      const value = typeof raw === 'string' ? raw.trim() : '';
      if (!value) return fail(400, `value for ${name} is required`);
      toSet.push([name as ProviderKeyName, value]);
    }
    for (const [name, value] of toSet) await svc.repo.setEnvKey(name, value);
    for (const name of clearKeys) await svc.repo.clearEnvKey(String(name));
    return ok({ keys: readKeyStates(svc.vaultDir) });
  } catch (err) {
    return fromError(err);
  }
}
