import { getVault, type VaultService } from '@/lib/vault/service';
import { normalizeLanguageInput } from '@/lib/media/language'
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import { probeCloudModels, probeLocalProvider, type CloudModelsResult, type LocalProbeResult } from '@/lib/local/providers';
import { readEnv } from '@/lib/vault/env';
import { PROVIDER_KEY_SET, readKeyStates, type KeyState, type ProviderKeyName } from '@/lib/local/providerKeys';
import type { FlowrConfig } from '@/lib/vault/schemas';
import { MEMORY_BUDGET_PRESETS, clampInt, MEMORY_TOKEN_RANGE, MEMORY_PER_MEMORY_RANGE } from '@/lib/memory/budget';
import { clearModelCapabilityCache } from '@/lib/agent/modelCapabilities';
import { buildModelMeta, type ModelMeta } from '@/lib/agent/modelMeta';

export const dynamic = 'force-dynamic';

interface LocalState {
  vaultPath: string;
  model: FlowrConfig['model'];
  web: FlowrConfig['web'];
  localUrls: FlowrConfig['local'];
  modelCapabilities: FlowrConfig['model_capabilities'];
  media: FlowrConfig['media'];
  agent: { auto_compress_at: number; preset: 'light' | 'default' | 'max'; overrides: Record<string, unknown> };
  shell: FlowrConfig['shell'];
  personalization: FlowrConfig['personalization'];
  profile: FlowrConfig['profile'];
  notifications: FlowrConfig['notifications'];
  usage: FlowrConfig['usage'];
  updates: FlowrConfig['updates'];
  memory: FlowrConfig['memory'];
  skills: FlowrConfig['skills'];
  ui: FlowrConfig['ui'];
  local: { ollama: LocalProbeResult; lmstudio: LocalProbeResult };
  /** Model ids for cloud providers whose key is configured (empty when no key). */
  cloud: { openrouter: string[]; gemini: string[] };
  /** Why a configured cloud provider's model list failed (403/network); omitted when fine. */
  cloudErrors?: Partial<Record<'openrouter' | 'gemini', string>>;
  /** Per-model modalities / tools / reasoning metadata keyed by provider:model. */
  modelMeta: Record<string, ModelMeta>;
  keys: Record<ProviderKeyName, KeyState>;
}

async function buildState(svc: VaultService): Promise<LocalState> {
  const config = await svc.repo.getConfig();
  const env = readEnv(svc.vaultDir);
  const [ollama, lmstudio, openrouterRes, geminiRes]: [LocalProbeResult, LocalProbeResult, CloudModelsResult, CloudModelsResult] = await Promise.all([
    probeLocalProvider('ollama', config.local.ollama_url),
    probeLocalProvider('lmstudio', config.local.lmstudio_url),
    env.OPENROUTER_API_KEY ? probeCloudModels('openrouter', env.OPENROUTER_API_KEY) : Promise.resolve({ models: [] as string[] }),
    env.GEMINI_API_KEY ? probeCloudModels('gemini', env.GEMINI_API_KEY) : Promise.resolve({ models: [] as string[] }),
  ]);
  const openrouterModels = openrouterRes.models;
  const geminiModels = geminiRes.models;
  const cloudErrors: Partial<Record<'openrouter' | 'gemini', string>> = {};
  if (env.OPENROUTER_API_KEY && openrouterRes.error) cloudErrors.openrouter = openrouterRes.error;
  if (env.GEMINI_API_KEY && geminiRes.error) cloudErrors.gemini = geminiRes.error;
  const modelMeta = await buildModelMeta(config, { local: { ollama, lmstudio }, cloud: { openrouter: openrouterModels, gemini: geminiModels } })
  return {
    vaultPath: svc.vaultDir,
    model: config.model,
    web: config.web,
    localUrls: config.local,
    modelCapabilities: config.model_capabilities,
    media: config.media,
    agent: { auto_compress_at: config.agent.auto_compress_at, preset: config.agent.preset, overrides: config.agent.overrides },
    shell: config.shell,
    personalization: config.personalization,
    profile: config.profile,
    notifications: config.notifications,
    usage: config.usage,
    updates: config.updates,
    memory: config.memory,
    skills: config.skills,
    ui: config.ui,
    local: { ollama, lmstudio },
    cloud: { openrouter: openrouterModels, gemini: geminiModels },
    cloudErrors,
    modelMeta,
    keys: readKeyStates(svc.vaultDir),
  };
}

/** Fast state without touching provider networks: config, keys, URLs and empty model catalogs. */
async function buildBaseState(svc: VaultService): Promise<LocalState> {
  const config = await svc.repo.getConfig();
  return {
    vaultPath: svc.vaultDir,
    model: config.model,
    web: config.web,
    localUrls: config.local,
    modelCapabilities: config.model_capabilities,
    media: config.media,
    agent: { auto_compress_at: config.agent.auto_compress_at, preset: config.agent.preset, overrides: config.agent.overrides },
    shell: config.shell,
    personalization: config.personalization,
    profile: config.profile,
    notifications: config.notifications,
    usage: config.usage,
    updates: config.updates,
    memory: config.memory,
    skills: config.skills,
    ui: config.ui,
    local: {
      ollama: { url: config.local.ollama_url, reachable: false, models: [] },
      lmstudio: { url: config.local.lmstudio_url, reachable: false, models: [] },
    },
    cloud: { openrouter: [], gemini: [] },
    cloudErrors: {},
    modelMeta: {},
    keys: readKeyStates(svc.vaultDir),
  };
}

/** GET /api/local/config — settings + masked key states + local server probes. Never returns raw keys.
 *  `?scope=base` skips all provider/model probing so pages can paint immediately. */
export async function GET(req?: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const baseOnly = !!req && new URL(req.url).searchParams.get('scope') === 'base';
    return ok(await (baseOnly ? buildBaseState(svc) : buildState(svc)));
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
      profile?: unknown;
      notifications?: unknown;
      usage?: unknown;
      updates?: unknown;
      memory?: unknown;
      skills?: unknown;
      ui?: unknown;
      model_capabilities?: unknown;
      media?: unknown;
    }>(req);
    const patch: Record<string, unknown> = {};
    if (body.model !== undefined) {
      if (!isObject(body.model)) return fail(400, 'model must be an object.');
      const cur = (patch.model as Record<string, unknown> | undefined) ?? {};
      const next: Record<string, unknown> = { ...cur };
      const bm = body.model;
      if (bm.provider !== undefined) {
        if (typeof bm.provider !== 'string' || !['ollama', 'lmstudio', 'openrouter', 'gemini'].includes(bm.provider)) {
          return fail(400, 'model.provider must be ollama, lmstudio, openrouter or gemini.');
        }
        next.provider = bm.provider;
      }
      if (bm.model !== undefined) {
        if (typeof bm.model !== 'string' || bm.model.length > 300) return fail(400, 'model.model must be a string up to 300 chars.');
        next.model = bm.model.trim();
      }
      if (bm.temperature !== undefined) {
        if (typeof bm.temperature !== 'number' || !Number.isFinite(bm.temperature) || bm.temperature < 0 || bm.temperature > 2) {
          return fail(400, 'model.temperature must be a number between 0 and 2.');
        }
        next.temperature = bm.temperature;
      }
      if (bm.thinking !== undefined) {
        if (typeof bm.thinking !== 'boolean') return fail(400, 'model.thinking must be a boolean.');
        next.thinking = bm.thinking;
      }
      if (bm.effort !== undefined) {
        if (typeof bm.effort !== 'string' || !['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(bm.effort)) {
          return fail(400, 'model.effort is invalid.');
        }
        next.effort = bm.effort;
      }
      const keyList = (raw: unknown, label: string, max: number): string[] | null => {
        if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string')) return null;
        const clean = [...new Set((raw as string[]).map((x) => x.trim()).filter((x) => x.length > 0 && x.length <= 240 && /^[a-z]+:.+/.test(x)))]
        if (clean.length !== raw.length || clean.length > max) return null;
        return clean;
      };
      if (bm.fallbacks !== undefined) {
        const list = keyList(bm.fallbacks, 'model.fallbacks', 3);
        if (!list) return fail(400, 'model.fallbacks must be an array of up to 3 provider:model keys.');
        next.fallbacks = list;
      }
      if (bm.favourite_models !== undefined) {
        const list = keyList(bm.favourite_models, 'model.favourite_models', 5000);
        if (!list) return fail(400, 'model.favourite_models must be an array of provider:model keys.');
        next.favourite_models = list;
      }
      if (bm.hidden_models !== undefined) {
        const list = keyList(bm.hidden_models, 'model.hidden_models', 5000);
        if (!list) return fail(400, 'model.hidden_models must be an array of provider:model keys.');
        next.hidden_models = list;
      }
      if (bm.picker_icons !== undefined) {
        if (typeof bm.picker_icons !== 'boolean') return fail(400, 'model.picker_icons must be a boolean.');
        next.picker_icons = bm.picker_icons;
      }
      if (bm.retries !== undefined) {
        if (typeof bm.retries !== 'number' || !Number.isInteger(bm.retries) || bm.retries < 1 || bm.retries > 5) {
          return fail(400, 'model.retries must be an integer from 1 to 5.');
        }
        next.retries = bm.retries;
      }
      if (bm.retry_delay_s !== undefined) {
        if (typeof bm.retry_delay_s !== 'number' || ![1, 2, 5, 10].includes(bm.retry_delay_s)) {
          return fail(400, 'model.retry_delay_s must be 1, 2, 5 or 10 seconds.');
        }
        next.retry_delay_s = bm.retry_delay_s;
      }
      if (bm.switch_on_fail !== undefined) {
        if (typeof bm.switch_on_fail !== 'boolean') return fail(400, 'model.switch_on_fail must be a boolean.');
        next.switch_on_fail = bm.switch_on_fail;
      }
      if (Object.keys(next).length > 0) patch.model = next;
    }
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
      if (body.shell.mode === 'ask' || body.shell.mode === 'allowlist' || body.shell.mode === 'auto' || body.shell.mode === 'off') {
        nextShell.mode = body.shell.mode;
      } else if (body.shell.mode !== undefined) {
        return fail(400, 'shell.mode must be ask, allowlist, auto or off.');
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
    if (body.model_capabilities !== undefined) {
      if (!isObject(body.model_capabilities)) return fail(400, 'model_capabilities must be an object keyed by provider:model.');
      const clean: Record<string, Record<string, unknown>> = {};
      for (const [rawKey, rawVal] of Object.entries(body.model_capabilities)) {
        const key = rawKey.trim();
        if (!/^(ollama|lmstudio|openrouter|gemini):.+/.test(key) || key.length > 240) {
          return fail(400, `model_capabilities key is invalid: ${key} (expected provider:model).`);
        }
        if (rawVal === null) continue;
        if (!isObject(rawVal)) return fail(400, `model_capabilities["${key}"] must be an object.`);
        const entry: Record<string, unknown> = {};
        for (const flag of ['vision', 'video', 'pdf', 'audio', 'tools'] as const) {
          if (rawVal[flag] === undefined) continue;
          if (typeof rawVal[flag] !== 'boolean') return fail(400, `model_capabilities["${key}"].${flag} must be a boolean.`);
          entry[flag] = rawVal[flag];
        }
        if (rawVal.context_window !== undefined) {
          if (typeof rawVal.context_window !== 'number' || !Number.isFinite(rawVal.context_window)) {
            return fail(400, `model_capabilities["${key}"].context_window must be a number.`);
          }
          const win = Math.round(rawVal.context_window);
          if (win < 1024 || win > 4_000_000) {
            return fail(400, `model_capabilities["${key}"].context_window must be between 1024 and 4000000.`);
          }
          entry.context_window = win;
        }
        if (Object.keys(entry).length > 0) clean[key] = entry;
      }
      patch.model_capabilities = clean;
    }
    if (body.media !== undefined) {
      if (!isObject(body.media)) return fail(400, 'media must be an object.');
      const cur = (patch.media as Record<string, unknown> | undefined) ?? {};
      const next: Record<string, unknown> = { ...cur };
      if (body.media.whisper_model !== undefined) {
        const wm = typeof body.media.whisper_model === 'string' ? body.media.whisper_model.trim() : '';
        const local = ['tiny', 'base', 'small', 'medium', 'large-v3-turbo'].includes(wm);
        const cloud = /^gemini:[a-z0-9._/-]+$/i.test(wm) && wm.length <= 160;
        if (!local && !cloud) {
          return fail(400, 'media.whisper_model must be a local Whisper model or a gemini:<voice-model> key.');
        }
        next.whisper_model = wm;
      }
      if (body.media.language !== undefined) {
        if (typeof body.media.language !== 'string') return fail(400, 'media.language must be a string.');
        const lang = normalizeLanguageInput(body.media.language);
        if (lang === null) {
          return fail(400, 'media.language must be empty, "auto", or a language code/name like "en", "cs" or "czech".');
        }
        next.language = lang;
      }
      if (body.media.max_duration_min !== undefined) {
        if (typeof body.media.max_duration_min !== 'number' || !Number.isFinite(body.media.max_duration_min)) {
          return fail(400, 'media.max_duration_min must be a number.');
        }
        const mins = Math.round(body.media.max_duration_min);
        if (mins < 1 || mins > 360) return fail(400, 'media.max_duration_min must be between 1 and 360.');
        next.max_duration_min = mins;
      }
      if (body.media.cookies_file !== undefined) {
        if (typeof body.media.cookies_file !== 'string' || body.media.cookies_file.length > 500) {
          return fail(400, 'media.cookies_file must be a string up to 500 characters.');
        }
        next.cookies_file = body.media.cookies_file.trim();
      }
      patch.media = next;
    }
    if (isObject(body.ui) && isObject(body.ui.chat)) {
      const chat = body.ui.chat;
      const next: Record<string, unknown> = {};
      if (typeof chat.show_thinking === 'boolean') next.show_thinking = chat.show_thinking;
      if (chat.tool_display === 'compact' || chat.tool_display === 'extended') next.tool_display = chat.tool_display;
      if (chat.process_after === 'show' || chat.process_after === 'collapse' || chat.process_after === 'hide') next.process_after = chat.process_after;
      if (chat.context_bar === 'off' || chat.context_bar === 'linear' || chat.context_bar === 'circle' || chat.context_bar === 'percent') next.context_bar = chat.context_bar;
      if (typeof chat.context_bar_code_only === 'boolean') next.context_bar_code_only = chat.context_bar_code_only;
      if (typeof chat.show_working_notes === 'boolean') next.show_working_notes = chat.show_working_notes;
      if (chat.tool_cards === 'keep' || chat.tool_cards === 'hide') next.tool_cards = chat.tool_cards;
      if (chat.tool_card_timeout_min !== undefined) {
        if (typeof chat.tool_card_timeout_min !== 'number' || !Number.isFinite(chat.tool_card_timeout_min)) {
          return fail(400, 'ui.chat.tool_card_timeout_min must be a number (minutes; 0 = never).');
        }
        next.tool_card_timeout_min = clampInt(chat.tool_card_timeout_min, 0, 120);
      }
      if (chat.mode !== undefined) {
        if (chat.mode !== 'chat' && chat.mode !== 'code') return fail(400, 'ui.chat.mode must be "chat" or "code".');
        next.mode = chat.mode;
      }
      if (Object.keys(next).length > 0) patch.ui = { ...(isObject(patch.ui) ? patch.ui : {}), chat: next };
    }
    if (isObject(body.ui) && typeof body.ui.activity_island === 'boolean') {
      patch.ui = { ...(isObject(patch.ui) ? patch.ui : {}), activity_island: body.ui.activity_island };
    }
    if (isObject(body.ui) && body.ui.startup !== undefined) {
      if (!isObject(body.ui.startup)) return fail(400, 'ui.startup must be an object.');
      const view = body.ui.startup.view;
      if (view !== 'last' && view !== 'home') return fail(400, 'ui.startup.view must be last or home.');
      patch.ui = { ...(isObject(patch.ui) ? patch.ui : {}), startup: { view } };
    }
    if (isObject(body.ui) && body.ui.confirm_delete !== undefined) {
      if (typeof body.ui.confirm_delete !== 'boolean') return fail(400, 'ui.confirm_delete must be a boolean.');
      patch.ui = { ...(isObject(patch.ui) ? patch.ui : {}), confirm_delete: body.ui.confirm_delete };
    }
    if (isObject(body.ui) && body.ui.appearance !== undefined) {
      if (!isObject(body.ui.appearance)) return fail(400, 'ui.appearance must be an object.');
      const a = body.ui.appearance;
      const nextApp: Record<string, unknown> = {};
      if (a.theme !== undefined) {
        if (a.theme !== 'dark' && a.theme !== 'light' && a.theme !== 'auto') return fail(400, 'ui.appearance.theme must be dark, light or auto.');
        nextApp.theme = a.theme;
      }
      if (a.accent !== undefined) {
        if (typeof a.accent !== 'string' || !['blue', 'violet', 'cyan', 'amber', 'red', 'graphite'].includes(a.accent)) {
          return fail(400, 'ui.appearance.accent must be blue, violet, cyan, amber, red or graphite.');
        }
        nextApp.accent = a.accent;
      }
      if (a.font !== undefined) {
        if (a.font !== 'sans' && a.font !== 'serif') return fail(400, 'ui.appearance.font must be sans or serif.');
        nextApp.font = a.font;
      }
      if (a.sidebar_density !== undefined) {
        if (a.sidebar_density !== 'comfortable' && a.sidebar_density !== 'compact') return fail(400, 'ui.appearance.sidebar_density must be comfortable or compact.');
        nextApp.sidebar_density = a.sidebar_density;
      }
      if (a.reduce_motion !== undefined) {
        if (typeof a.reduce_motion !== 'boolean') return fail(400, 'ui.appearance.reduce_motion must be a boolean.');
        nextApp.reduce_motion = a.reduce_motion;
      }
      if (a.sidebar_colored_icons !== undefined) {
        if (typeof a.sidebar_colored_icons !== 'boolean') return fail(400, 'ui.appearance.sidebar_colored_icons must be a boolean.');
        nextApp.sidebar_colored_icons = a.sidebar_colored_icons;
      }
      if (a.interface_zoom !== undefined) {
        if (typeof a.interface_zoom !== 'number' || !Number.isFinite(a.interface_zoom) || ![90, 95, 100, 105, 110].includes(a.interface_zoom)) {
          return fail(400, 'ui.appearance.interface_zoom must be 90 to 110 in steps of 5.');
        }
        nextApp.interface_zoom = a.interface_zoom;
      }
      if (a.text_size !== undefined) {
        if (typeof a.text_size !== 'number' || !Number.isInteger(a.text_size) || a.text_size < 12 || a.text_size > 20) {
          return fail(400, 'ui.appearance.text_size must be an integer from 12 to 20.');
        }
        nextApp.text_size = a.text_size;
      }
      if (Object.keys(nextApp).length > 0) patch.ui = { ...(isObject(patch.ui) ? patch.ui : {}), appearance: nextApp };
    }
    if (body.profile !== undefined) {
      if (!isObject(body.profile)) return fail(400, 'profile must be an object.');
      const nextProfile: Record<string, unknown> = {};
      if (body.profile.name !== undefined) {
        if (typeof body.profile.name !== 'string' || body.profile.name.length > 120) {
          return fail(400, 'profile.name must be a string up to 120 characters.');
        }
        nextProfile.name = body.profile.name.trim();
      }
      if (Object.keys(nextProfile).length > 0) patch.profile = nextProfile;
    }
    if (body.notifications !== undefined) {
      if (!isObject(body.notifications)) return fail(400, 'notifications must be an object.');
      const n = body.notifications;
      const nextNotif: Record<string, unknown> = {};
      for (const key of ['desktop', 'task_reminders', 'notify_on_ai_finish', 'notify_on_approval', 'notify_on_error'] as const) {
        if (n[key] === undefined) continue;
        if (typeof n[key] !== 'boolean') return fail(400, `notifications.${key} must be a boolean.`);
        nextNotif[key] = n[key];
      }
      if (n.reminder_lead_min !== undefined) {
        if (![0, 15, 60, 1440].includes(n.reminder_lead_min as number)) {
          return fail(400, 'notifications.reminder_lead_min must be 0, 15, 60 or 1440 minutes.');
        }
        nextNotif.reminder_lead_min = n.reminder_lead_min;
      }
      if (Object.keys(nextNotif).length > 0) patch.notifications = nextNotif;
    }
    if (body.usage !== undefined) {
      if (!isObject(body.usage)) return fail(400, 'usage must be an object.');
      const u = body.usage;
      const nextUsage: Record<string, unknown> = {};
      if (u.budget !== undefined) {
        if (u.budget !== null && (typeof u.budget !== 'number' || !Number.isFinite(u.budget) || u.budget < 0 || u.budget > 1_000_000)) {
          return fail(400, 'usage.budget must be null or a number between 0 and 1000000.');
        }
        nextUsage.budget = u.budget === null ? null : Math.round(u.budget * 100) / 100;
      }
      if (u.warn_pct !== undefined) {
        if (typeof u.warn_pct !== 'number' || !Number.isInteger(u.warn_pct) || u.warn_pct < 1 || u.warn_pct > 100) {
          return fail(400, 'usage.warn_pct must be an integer from 1 to 100.');
        }
        nextUsage.warn_pct = u.warn_pct;
      }
      if (u.warn !== undefined) {
        if (typeof u.warn !== 'boolean') return fail(400, 'usage.warn must be a boolean.');
        nextUsage.warn = u.warn;
      }
      if (Object.keys(nextUsage).length > 0) patch.usage = nextUsage;
    }
    if (body.updates !== undefined) {
      if (!isObject(body.updates)) return fail(400, 'updates must be an object.');
      const nextUpdates: Record<string, unknown> = {};
      if (body.updates.auto !== undefined) {
        if (typeof body.updates.auto !== 'boolean') return fail(400, 'updates.auto must be a boolean.');
        nextUpdates.auto = body.updates.auto;
      }
      if (body.updates.channel !== undefined) {
        if (body.updates.channel !== 'stable' && body.updates.channel !== 'beta' && body.updates.channel !== 'alpha') {
          return fail(400, 'updates.channel must be stable, beta or alpha.');
        }
        nextUpdates.channel = body.updates.channel;
      }
      if (Object.keys(nextUpdates).length > 0) patch.updates = nextUpdates;
    }
    if (isObject(body.ui) && isObject(body.ui.browser) && body.ui.browser.search_engine !== undefined) {
      const se = body.ui.browser.search_engine;
      if (typeof se !== 'string' || !['duckduckgo', 'google', 'brave', 'bing', 'startpage'].includes(se)) {
        return fail(400, 'ui.browser.search_engine must be duckduckgo, google, brave, bing or startpage.');
      }
      patch.ui = { ...(isObject(patch.ui) ? patch.ui : {}), browser: { search_engine: se } };
    }
    if (isObject(body.skills)) {
      const s = body.skills;
      const nextSkills: Record<string, unknown> = {};
      for (const key of ['disabled', 'seeded'] as const) {
        if (s[key] === undefined) continue;
        if (!Array.isArray(s[key]) || !(s[key] as unknown[]).every((x) => typeof x === 'string')) {
          return fail(400, `skills.${key} must be an array of skill names.`);
        }
        nextSkills[key] = [...new Set((s[key] as string[]).map((x) => x.trim()).filter(Boolean))];
      }
      if (Object.keys(nextSkills).length > 0) patch.skills = nextSkills;
    }
    if (Object.keys(patch).length === 0) return fail(400, 'nothing to update');
    const config = await svc.repo.updateConfig(patch, patch.model_capabilities !== undefined ? { replace: ['model_capabilities'] } : undefined);
    clearModelCapabilityCache();
    return ok({
      model: config.model,
      web: config.web,
      localUrls: config.local,
      modelCapabilities: config.model_capabilities,
      media: config.media,
      agent: { auto_compress_at: config.agent.auto_compress_at, preset: config.agent.preset, overrides: config.agent.overrides },
      shell: config.shell,
      personalization: config.personalization,
      profile: config.profile,
      notifications: config.notifications,
      usage: config.usage,
      updates: config.updates,
      memory: config.memory,
      skills: config.skills,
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
