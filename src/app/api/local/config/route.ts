import { getVault, type VaultService } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import { listCloudModels, probeLocalProvider, type LocalProbeResult } from '@/lib/local/providers';
import { readEnv } from '@/lib/vault/env';
import { PROVIDER_KEY_SET, readKeyStates, type KeyState, type ProviderKeyName } from '@/lib/local/providerKeys';
import type { FlowrConfig } from '@/lib/vault/schemas';
import { MEMORY_BUDGET_PRESETS, clampInt, MEMORY_TOKEN_RANGE, MEMORY_PER_MEMORY_RANGE } from '@/lib/memory/budget';

export const dynamic = 'force-dynamic';

interface LocalState {
  vaultPath: string;
  model: FlowrConfig['model'];
  web: FlowrConfig['web'];
  localUrls: FlowrConfig['local'];
  agent: { auto_compress_at: number; preset: 'light' | 'default' | 'max'; overrides: Record<string, unknown> };
  shell: FlowrConfig['shell'];
  personalization: FlowrConfig['personalization'];
  memory: FlowrConfig['memory'];
  ui: FlowrConfig['ui'];
  local: { ollama: LocalProbeResult; lmstudio: LocalProbeResult };
  /** Model ids for cloud providers whose key is configured (empty when no key). */
  cloud: { openrouter: string[]; gemini: string[] };
  keys: Record<ProviderKeyName, KeyState>;
}

async function buildState(svc: VaultService): Promise<LocalState> {
  const config = await svc.repo.getConfig();
  const env = readEnv(svc.vaultDir);
  const [ollama, lmstudio, openrouterModels, geminiModels] = await Promise.all([
    probeLocalProvider('ollama', config.local.ollama_url),
    probeLocalProvider('lmstudio', config.local.lmstudio_url),
    env.OPENROUTER_API_KEY ? listCloudModels('openrouter', env.OPENROUTER_API_KEY) : Promise.resolve([]),
    env.GEMINI_API_KEY ? listCloudModels('gemini', env.GEMINI_API_KEY) : Promise.resolve([]),
  ]);
  return {
    vaultPath: svc.vaultDir,
    model: config.model,
    web: config.web,
    localUrls: config.local,
    agent: { auto_compress_at: config.agent.auto_compress_at, preset: config.agent.preset, overrides: config.agent.overrides },
    shell: config.shell,
    personalization: config.personalization,
    memory: config.memory,
    ui: config.ui,
    local: { ollama, lmstudio },
    cloud: { openrouter: openrouterModels, gemini: geminiModels },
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
    const body = await readJson<{
      model?: unknown;
      web?: unknown;
      local?: unknown;
      agent?: unknown;
      shell?: unknown;
      personalization?: unknown;
      memory?: unknown;
      ui?: unknown;
    }>(req);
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
    if (isObject(body.personalization)) {
      const nextPerso: Record<string, unknown> = {};
      if (body.personalization.instructions !== undefined) {
        if (typeof body.personalization.instructions !== 'string') return fail(400, 'personalization.instructions must be a string.');
        if (body.personalization.instructions.length > 4000) return fail(400, 'personalization.instructions is too long (max 4000 characters).');
        nextPerso.instructions = body.personalization.instructions;
      }
      if (body.personalization.about_you !== undefined) {
        if (typeof body.personalization.about_you !== 'string') return fail(400, 'personalization.about_you must be a string.');
        if (body.personalization.about_you.length > 4000) return fail(400, 'personalization.about_you is too long (max 4000 characters).');
        nextPerso.about_you = body.personalization.about_you;
      }
      if (Object.keys(nextPerso).length > 0) patch.personalization = nextPerso;
    }
    if (isObject(body.memory)) {
      const nextMemory: Record<string, unknown> = {};
      const m = body.memory;
      if (m.saving !== undefined) {
        if (m.saving !== 'off' && m.saving !== 'low' && m.saving !== 'default' && m.saving !== 'often') return fail(400, 'memory.saving must be off, low, default or often.');
        nextMemory.saving = m.saving;
      }
      for (const key of ['ask_before', 'suggest_related'] as const) {
        if (m[key] !== undefined) {
          if (typeof m[key] !== 'boolean') return fail(400, `memory.${key} must be a boolean.`);
          nextMemory[key] = m[key];
        }
      }
      if (m.budget_preset !== undefined) {
        if (m.budget_preset !== 'low' && m.budget_preset !== 'default' && m.budget_preset !== 'high' && m.budget_preset !== 'ultra' && m.budget_preset !== 'custom') {
          return fail(400, 'memory.budget_preset must be low, default, high, ultra or custom.');
        }
        nextMemory.budget_preset = m.budget_preset;
        if (m.budget_preset !== 'custom') {
          const spec = MEMORY_BUDGET_PRESETS[m.budget_preset as keyof typeof MEMORY_BUDGET_PRESETS];
          nextMemory.total_tokens = spec.total;
          nextMemory.per_memory_tokens = spec.perMemory;
        }
      }
      if (m.total_tokens !== undefined) {
        if (typeof m.total_tokens !== 'number' || !Number.isFinite(m.total_tokens)) return fail(400, 'memory.total_tokens must be a number.');
        nextMemory.total_tokens = clampInt(m.total_tokens, MEMORY_TOKEN_RANGE.min, MEMORY_TOKEN_RANGE.max);
        if (m.budget_preset === undefined) nextMemory.budget_preset = 'custom';
      }
      if (m.per_memory_tokens !== undefined) {
        if (typeof m.per_memory_tokens !== 'number' || !Number.isFinite(m.per_memory_tokens)) return fail(400, 'memory.per_memory_tokens must be a number.');
        nextMemory.per_memory_tokens = clampInt(m.per_memory_tokens, MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.max);
      }
      if (m.background_model !== undefined) {
        if (m.background_model === 'auto') nextMemory.background_model = 'auto';
        else if (isObject(m.background_model)) {
          const prov = m.background_model.provider;
          const model = m.background_model.model;
          if (prov !== 'ollama' && prov !== 'lmstudio' && prov !== 'openrouter' && prov !== 'gemini') return fail(400, 'memory.background_model.provider is invalid.');
          if (typeof model !== 'string' || !model.trim()) return fail(400, 'memory.background_model.model is required.');
          nextMemory.background_model = { provider: prov, model: model.trim() };
        } else return fail(400, 'memory.background_model must be auto or { provider, model }.');
      }
      if (Object.keys(nextMemory).length > 0) patch.memory = nextMemory;
    }
    if (isObject(body.ui) && isObject(body.ui.chat)) {
      const chat = body.ui.chat;
      const next: Record<string, unknown> = {};
      if (typeof chat.show_thinking === 'boolean') next.show_thinking = chat.show_thinking;
      if (chat.tool_display === 'compact' || chat.tool_display === 'extended') next.tool_display = chat.tool_display;
      if (chat.process_after === 'show' || chat.process_after === 'collapse' || chat.process_after === 'hide') next.process_after = chat.process_after;
      if (chat.context_bar === 'linear' || chat.context_bar === 'circle' || chat.context_bar === 'percent') next.context_bar = chat.context_bar;
      if (chat.tool_cards === 'keep' || chat.tool_cards === 'hide') next.tool_cards = chat.tool_cards;
      if (chat.tool_card_timeout_min !== undefined) {
        if (typeof chat.tool_card_timeout_min !== 'number' || !Number.isFinite(chat.tool_card_timeout_min)) {
          return fail(400, 'ui.chat.tool_card_timeout_min must be a number (minutes; 0 = never).');
        }
        next.tool_card_timeout_min = clampInt(chat.tool_card_timeout_min, 0, 120);
      }
      if (Object.keys(next).length > 0) patch.ui = { ...(isObject(patch.ui) ? patch.ui : {}), chat: next };
    }
    if (isObject(body.ui) && typeof body.ui.activity_island === 'boolean') {
      patch.ui = { ...(isObject(patch.ui) ? patch.ui : {}), activity_island: body.ui.activity_island };
    }
    if (Object.keys(patch).length === 0) return fail(400, 'nothing to update');
    const config = await svc.repo.updateConfig(patch);
    return ok({
      model: config.model,
      web: config.web,
      localUrls: config.local,
      agent: { auto_compress_at: config.agent.auto_compress_at, preset: config.agent.preset, overrides: config.agent.overrides },
      shell: config.shell,
      personalization: config.personalization,
      memory: config.memory,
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
