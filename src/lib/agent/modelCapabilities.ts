import type { ModelCapabilities } from '@/lib/attachments/types';
import type { ModelProviderId } from '@/lib/agent/models/types';
import type { FlowrConfig } from '@/lib/vault/schemas';

const TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4_000;
const DEFAULT_MAX_IMAGES = 10;
const DEFAULT_MAX_IMAGE_BYTES = 20 * 1024 * 1024;

interface CacheEntry {
  at: number;
  caps: ModelCapabilities;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<ModelCapabilities>>();

export function clearModelCapabilityCache(): void {
  cache.clear();
  inflight.clear();
}

export type CapabilityOverride = {
  vision?: boolean;
  video?: boolean;
  pdf?: boolean;
  audio?: boolean;
  tools?: boolean;
  context_window?: number;
};

export function capabilityOverrideFor(
  cfg: { model_capabilities?: Record<string, CapabilityOverride> } | undefined,
  provider: string,
  model: string,
): CapabilityOverride | undefined {
  const map = cfg?.model_capabilities
  if (!map || !model) return undefined
  const direct = map[`${provider}:${model}`]
  if (direct) return direct
  const lower = `${provider}:${model}`.toLowerCase()
  for (const [k, v] of Object.entries(map)) {
    if (k.toLowerCase() === lower) return v
  }
  return undefined
}

export function applyCapabilityOverride(caps: ModelCapabilities, override: CapabilityOverride | undefined): ModelCapabilities {
  if (!override) return caps
  const next: ModelCapabilities = { ...caps }
  let changed = false
  for (const key of ['vision', 'video', 'pdf', 'audio', 'tools'] as const) {
    const v = override[key]
    if (typeof v === 'boolean') {
      next[key] = v
      changed = true
    }
  }
  if (next.vision) {
    next.maxImageCount = next.maxImageCount || Math.max(DEFAULT_MAX_IMAGES, 10)
    next.maxImageBytes = next.maxImageBytes || DEFAULT_MAX_IMAGE_BYTES
  } else if (override.vision === false) {
    next.maxImageCount = 0
    next.maxImageBytes = 0
  }
  if (typeof override.context_window === 'number' && Number.isFinite(override.context_window)) {
    next.contextWindow = Math.round(override.context_window)
    changed = true
  }
  if (changed) {
    next.overridden = true
    next.unknown = false
  }
  return next
}

function normalizeBase(url: string | undefined, fallback: string): string {
  return (url?.trim() || fallback).replace(/\/+$/, '');
}

function geminiCapabilities(model: string): ModelCapabilities {
  const id = model.toLowerCase();
  const legacyTextOnly = /^gemini-(1\.0|pro-vision|embedding)/.test(id);
  return {
    provider: 'gemini',
    model,
    vision: /^gemini-/.test(id) && !legacyTextOnly,
    video: /^gemini-(1\.5|2|3|4|pro|flash|ultra)/.test(id),
    pdf: /^gemini-/.test(id) && !legacyTextOnly,
    maxImageCount: 16,
    maxImageBytes: DEFAULT_MAX_IMAGE_BYTES,
    ...(/^gemini-(1\.5|2|3|4)/.test(model.toLowerCase().replace(/^models\//, '')) ? { contextWindow: 1_048_576 } : {}),
  };
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: { accept: 'application/json', ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function modalityPortal(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string').map((s) => s.toLowerCase());
  if (typeof value === 'string') return value.split(/[|,/]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return [];
}

async function lookupOpenRouter(model: string, baseUrl: string): Promise<ModelCapabilities> {
  const data = (await fetchJson(`${baseUrl}/models`)) as { data?: Array<Record<string, unknown>> };
  const list = Array.isArray(data?.data) ? data.data : [];
  const hit = list.find((m) => {
    const id = typeof m.id === 'string' ? m.id : '';
    return id === model || id.toLowerCase() === model.toLowerCase();
  });
  if (!hit) {
    return { provider: 'openrouter', model, vision: false, video: false, pdf: false, maxImageCount: 0, maxImageBytes: 0, unknown: true };
  }
  const arch = (hit.architecture ?? {}) as Record<string, unknown>;
  const mods = modalityPortal(arch.input_modalities ?? hit.input_modalities);
  const ctxRaw = typeof hit.context_length === 'number' ? hit.context_length : typeof hit.top_provider === 'object' && hit.top_provider && typeof (hit.top_provider as Record<string, unknown>).context_length === 'number' ? ((hit.top_provider as Record<string, unknown>).context_length as number) : null;
  const ctx = ctxRaw && ctxRaw >= 1000 && ctxRaw <= 20_000_000 ? Math.round(ctxRaw) : undefined;
  return {
    provider: 'openrouter',
    model,
    ...(ctx ? { contextWindow: ctx } : {}),
    vision: mods.includes('image'),
    // OpenAI-compatible adapter sends images/PDF files only; video stays gated to native Gemini.
    video: false,
    pdf: mods.includes('pdf') || mods.includes('file') || mods.includes('document'),
    maxImageCount: mods.includes('image') ? DEFAULT_MAX_IMAGES : 0,
    maxImageBytes: mods.includes('image') ? DEFAULT_MAX_IMAGE_BYTES : 0,
  };
}

async function lookupOllama(model: string, baseUrl: string): Promise<ModelCapabilities> {
  const data = (await fetchJson(`${baseUrl}/api/show`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model }),
  })) as { capabilities?: unknown; model_info?: Record<string, unknown> };
  const caps = Array.isArray(data?.capabilities)
    ? data.capabilities.filter((c): c is string => typeof c === 'string').map((c) => c.toLowerCase())
    : null;
  // Older Ollama servers: infer vision from projector/multimodal info when capabilities is absent.
  const infoKeys = Object.keys(data?.model_info ?? {}).join(' ').toLowerCase();
  const vision = caps ? caps.includes('vision') : /clip|vision|projector/.test(infoKeys);
  let ollamaCtx: number | undefined;
  for (const [k, v] of Object.entries(data?.model_info ?? {})) {
    if (k.endsWith('.context_length') && typeof v === 'number' && v >= 1000 && v <= 20_000_000) {
      ollamaCtx = Math.max(ollamaCtx ?? 0, Math.round(v));
    }
  }
  return {
    provider: 'ollama',
    model,
    ...(ollamaCtx ? { contextWindow: ollamaCtx } : {}),
    vision,
    video: false,
    pdf: false,
    ...(caps ? { tools: caps.includes('tools') } : {}),
    maxImageCount: vision ? DEFAULT_MAX_IMAGES : 0,
    maxImageBytes: vision ? DEFAULT_MAX_IMAGE_BYTES : 0,
    ...(caps ? {} : { unknown: true }),
  };
}

async function lookupLmStudio(model: string, lmRoot: string): Promise<ModelCapabilities> {
  let data: unknown;
  try {
    data = await fetchJson(`${lmRoot}/api/v0/models`);
  } catch {
    return { provider: 'lmstudio', model, vision: false, video: false, pdf: false, maxImageCount: 0, maxImageBytes: 0, unknown: true };
  }
  const list = Array.isArray((data as { data?: unknown })?.data)
    ? ((data as { data: unknown[] }).data as Array<Record<string, unknown>>)
    : Array.isArray(data)
      ? (data as Array<Record<string, unknown>>)
      : [];
  const hit = list.find((m) => {
    const id = typeof m.id === 'string' ? m.id : typeof m.model === 'string' ? m.model : '';
    return id === model || id.toLowerCase() === model.toLowerCase();
  });
  let vision = false;
  if (hit) {
    const caps = modalityPortal(hit.capabilities ?? (hit.vision === true ? ['vision'] : null));
    const arch = (hit.architecture ?? {}) as Record<string, unknown>;
    const mods = modalityPortal(arch.input_modalities ?? hit.input_modalities);
    // LM Studio /api/v0/models marks vision-language models as type: "vlm" (capabilities may only list tool_use).
    const type = typeof hit.type === 'string' ? hit.type.toLowerCase() : '';
    vision = hit.vision === true || type === 'vlm' || caps.includes('vision') || caps.includes('image') || mods.includes('image');
  }
  const rawCaps = hit && Array.isArray((hit as Record<string, unknown>).capabilities)
    ? ((hit as Record<string, unknown>).capabilities as unknown[]).filter((c): c is string => typeof c === 'string').map((c) => c.toLowerCase())
    : []
  const lmCtxRaw = hit && (typeof hit.loaded_context_length === 'number' ? hit.loaded_context_length : typeof hit.max_context_length === 'number' ? hit.max_context_length : null);
  const lmCtx = lmCtxRaw && lmCtxRaw >= 1000 && lmCtxRaw <= 20_000_000 ? Math.round(lmCtxRaw) : undefined;
  return {
    provider: 'lmstudio',
    model,
    ...(lmCtx ? { contextWindow: lmCtx } : {}),
    vision,
    video: false,
    pdf: false,
    ...(rawCaps.length ? { tools: rawCaps.includes('tool_use') || rawCaps.includes('tools') } : {}),
    maxImageCount: vision ? DEFAULT_MAX_IMAGES : 0,
    maxImageBytes: vision ? DEFAULT_MAX_IMAGE_BYTES : 0,
    ...(hit ? {} : { unknown: true }),
  };
}

/**
 * Capability lookup with 5-minute caching. Unknown / unreachable providers are treated as
 * text-only (never silently send an image to a model that might not accept it).
 */
export async function getModelCapabilities(
  provider: string,
  model: string,
  cfg?: Pick<FlowrConfig, 'local'> & { model_capabilities?: FlowrConfig['model_capabilities'] },
): Promise<ModelCapabilities> {
  const providerId = provider as ModelProviderId;
  const key = `${provider}:${model}`;
  const now = Date.now();
  const override = capabilityOverrideFor(cfg, provider, model);
  const cached = cache.get(key);
  if (cached && now - cached.at < TTL_MS) return applyCapabilityOverride(cached.caps, override);
  const pending = inflight.get(key);
  if (pending) return applyCapabilityOverride(await pending, override);
  const task = (async (): Promise<ModelCapabilities> => {
    let caps: ModelCapabilities;
    try {
      if (providerId === 'gemini') {
        caps = geminiCapabilities(model);
      } else if (providerId === 'openrouter') {
        const base = normalizeBase(undefined, 'https://openrouter.ai/api/v1');
        caps = await lookupOpenRouter(model, base);
      } else if (providerId === 'ollama') {
        const base = normalizeBase(cfg?.local?.ollama_url, 'http://127.0.0.1:11434');
        caps = await lookupOllama(model, base);
      } else if (providerId === 'lmstudio') {
        const root = normalizeBase(cfg?.local?.lmstudio_url, 'http://127.0.0.1:1234').replace(/\/v1$/i, '');
        caps = await lookupLmStudio(model, root);
      } else {
        caps = { provider: String(provider), model, vision: false, video: false, pdf: false, maxImageCount: 0, maxImageBytes: 0, unknown: true };
      }
    } catch {
      caps = { provider: String(provider), model, vision: false, video: false, pdf: false, maxImageCount: 0, maxImageBytes: 0, unknown: true };
    }
    // Cache only detected/base capabilities; manual overrides are applied per call so config edits
    // take effect immediately without waiting for the 5-minute TTL.
    cache.set(key, { at: Date.now(), caps });
    return caps;
  })();
  inflight.set(key, task);
  try {
    return applyCapabilityOverride(await task, override);
  } finally {
    inflight.delete(key);
  }
}
