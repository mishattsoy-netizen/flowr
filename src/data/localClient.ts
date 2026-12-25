/**
 * Browser-side client for /api/local/* (provider keys + model/web settings).
 * Never receives raw keys — only { configured, last4 } per key name.
 */

export type ProviderKeyName =
  | 'OPENROUTER_API_KEY'
  | 'GEMINI_API_KEY'
  | 'BRAVE_SEARCH_API_KEY'
  | 'EXA_API_KEY'
  | 'TAVILY_API_KEY'
  | 'FIRECRAWL_API_KEY';

export type AIProviderId = 'ollama' | 'lmstudio' | 'openrouter' | 'gemini';
export type LocalProviderId = 'ollama' | 'lmstudio';

export interface LocalProbe {
  url: string;
  reachable: boolean;
  models?: string[];
}

export interface KeyState {
  configured: boolean;
  last4: string | null;
}

export type KeysState = Record<ProviderKeyName, KeyState>;

export interface CapabilityOverrideState {
  vision?: boolean
  video?: boolean
  pdf?: boolean
  audio?: boolean
  tools?: boolean
  context_window?: number
}

export interface ModelPricingState {
  inputPerMillion: number
  outputPerMillion: number
}

export interface ModelMetaState {
  input: string[]
  output: string[]
  tools: boolean
  reasoning: boolean
  chat: boolean
  pricing?: ModelPricingState | null
}

export interface LocalConfigState {
  vaultPath: string;
  model: {
    provider: AIProviderId
    model: string
    temperature: number
    effort?: 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
    thinking?: boolean
    fallbacks: string[]
    retries?: number
    retry_delay_s?: number
    switch_on_fail?: boolean
    favourite_models: string[]
    hidden_models: string[]
    picker_icons?: boolean
  };
  web: { backend: string; searxng_url?: string; [k: string]: unknown };
  localUrls: { ollama_url: string; lmstudio_url: string };
  modelCapabilities?: Record<string, CapabilityOverrideState>;
  agent: { auto_compress_at: number; preset: 'light' | 'default' | 'max'; overrides: Record<string, unknown> };
  media?: { whisper_model: string; language: string; max_duration_min: number; cookies_file: string };
  shell: { mode: 'ask' | 'allowlist' | 'auto'; allow: string[]; deny: string[]; timeout_s: number };
  personalization: { instructions: string; about_you: string };
  profile?: { name: string };
  notifications?: { desktop: boolean; task_reminders: boolean; reminder_lead_min: 0 | 15 | 60 | 1440; notify_on_ai_finish: boolean };
  usage?: { budget: number | null; warn_pct: number };
  updates?: { auto: boolean; channel: 'stable' | 'beta' | 'alpha' };
  skills?: { disabled: string[]; seeded: string[] };
  memory: {
    saving: 'off' | 'low' | 'default' | 'often';
    ask_before: boolean;
    suggest_related: boolean;
    budget_preset: 'low' | 'default' | 'high' | 'ultra' | 'custom';
    total_tokens: number;
    per_memory_tokens: number;
    background_model: 'auto' | { provider: AIProviderId; model: string };
  };
  ui?: {
    chat: {
      show_thinking: boolean
      tool_display: 'compact' | 'extended'
      process_after: 'show' | 'collapse' | 'hide'
      context_bar?: 'linear' | 'circle' | 'percent'
      tool_cards?: 'keep' | 'hide'
      tool_card_timeout_min?: number
    }
    activity_island?: boolean
    startup?: { view: 'last' | 'home' }
    confirm_delete?: boolean
    appearance?: {
      theme?: 'dark' | 'light' | 'auto'
      accent?: 'blue' | 'violet' | 'cyan' | 'amber' | 'red' | 'graphite'
      font?: 'sans' | 'serif'
      sidebar_density?: 'comfortable' | 'compact'
      reduce_motion?: boolean
      sidebar_colored_icons?: boolean
      interface_zoom?: number
      text_size?: number
    }
    browser?: { search_engine?: string }
  };
  local: { ollama: LocalProbe; lmstudio: LocalProbe };
  /** Model ids for cloud providers whose key is configured. */
  cloud?: { openrouter?: string[]; gemini?: string[] };
  modelMeta?: Record<string, ModelMetaState>;
  keys: KeysState;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`invalid response from ${path} (${res.status})`);
  }
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `request failed: ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

export type TestTarget = 'ollama' | 'lmstudio' | 'openrouter' | 'gemini' | 'brave' | 'exa' | 'tavily' | 'firecrawl' | 'searxng';

export interface TestResult {
  ok: boolean;
  detail?: string;
  latencyMs: number;
}

export const KEY_TEST_TARGET: Partial<Record<ProviderKeyName, TestTarget>> = {
  OPENROUTER_API_KEY: 'openrouter',
  GEMINI_API_KEY: 'gemini',
  BRAVE_SEARCH_API_KEY: 'brave',
  EXA_API_KEY: 'exa',
  TAVILY_API_KEY: 'tavily',
  FIRECRAWL_API_KEY: 'firecrawl',
};

let lastConfigCache: LocalConfigState | null = null;

/** Last fully-loaded config from this session (models paid for in a previous background fetch). */
export function peekLocalConfigCache(): LocalConfigState | null {
  return lastConfigCache;
}

export function cacheLocalConfig(cfg: LocalConfigState): void {
  lastConfigCache = cfg;
}

export const localClient = {
  /**
   * GET config. `base: true` returns instantly with config + masked keys but no provider probes
   * or model catalogs; the default full fetch probes providers and builds modelMeta.
   */
  getConfig: async (opts?: { base?: boolean }): Promise<LocalConfigState> => {
    const cfg = await api<LocalConfigState>(`/api/local/config${opts?.base ? '?scope=base' : ''}`);
    if (!opts?.base) lastConfigCache = cfg;
    return cfg;
  },
  testProvider: (target: TestTarget) => api<TestResult>('/api/local/test', { method: 'POST', body: JSON.stringify({ target }) }),
  patchConfig: (patch: {
    model?: Partial<LocalConfigState['model']>;
    web?: Record<string, unknown>;
    local?: Partial<LocalConfigState['localUrls']>;
    model_capabilities?: Record<string, CapabilityOverrideState>;
    media?: Partial<NonNullable<LocalConfigState['media']>>;
    agent?: Partial<LocalConfigState['agent']>;
    shell?: Partial<LocalConfigState['shell']>;
    personalization?: Partial<LocalConfigState['personalization']>;
    profile?: { name?: string };
    notifications?: Partial<NonNullable<LocalConfigState['notifications']>>;
    usage?: { budget?: number | null; warn_pct?: number };
    updates?: Partial<NonNullable<LocalConfigState['updates']>>;
    memory?: Partial<LocalConfigState['memory']>;
    ui?: {
      chat?: Record<string, unknown>;
      activity_island?: boolean;
      startup?: { view?: 'last' | 'home' };
      confirm_delete?: boolean;
      appearance?: NonNullable<LocalConfigState['ui']>['appearance'];
      browser?: { search_engine?: string };
    };
  }) =>
    api<{
      model: LocalConfigState['model'];
      web: LocalConfigState['web'];
      localUrls: LocalConfigState['localUrls'];
      modelCapabilities?: LocalConfigState['modelCapabilities'];
      media?: LocalConfigState['media'];
      agent: LocalConfigState['agent'];
      shell: LocalConfigState['shell'];
      personalization: LocalConfigState['personalization'];
      profile?: LocalConfigState['profile'];
      notifications?: LocalConfigState['notifications'];
      usage?: LocalConfigState['usage'];
      updates?: LocalConfigState['updates'];
      memory: LocalConfigState['memory'];
      skills?: LocalConfigState['skills'];
      ui?: LocalConfigState['ui'];
    }>('/api/local/config', { method: 'PUT', body: JSON.stringify(patch) }),
  saveKeys: (payload: { setKeys?: Partial<Record<ProviderKeyName, string>>; clearKeys?: ProviderKeyName[] }) =>
    api<{ keys: KeysState }>('/api/local/config', { method: 'POST', body: JSON.stringify(payload) }),
};

/** Display metadata for the provider rows (wizard quick step + Settings → Providers). */
export const KEY_PROVIDERS: Array<{
  key: ProviderKeyName;
  label: string;
  ai: boolean;
  placeholder: string;
  helpUrl?: string;
}> = [
  { key: 'OPENROUTER_API_KEY', label: 'OpenRouter', ai: true, placeholder: 'sk-or-v1-…', helpUrl: 'https://openrouter.ai/keys' },
  { key: 'GEMINI_API_KEY', label: 'Gemini API', ai: true, placeholder: 'AIza…', helpUrl: 'https://aistudio.google.com/apikey' },
  { key: 'BRAVE_SEARCH_API_KEY', label: 'Brave Search', ai: false, placeholder: 'BSA…', helpUrl: 'https://api-dashboard.search.brave.com/app/keys' },
  { key: 'EXA_API_KEY', label: 'Exa', ai: false, placeholder: 'exa-…', helpUrl: 'https://dashboard.exa.ai/api-keys' },
  { key: 'TAVILY_API_KEY', label: 'Tavily', ai: false, placeholder: 'tvly-…', helpUrl: 'https://app.tavily.com/home' },
  { key: 'FIRECRAWL_API_KEY', label: 'Firecrawl', ai: false, placeholder: 'fc-…', helpUrl: 'https://www.firecrawl.dev/app/api-keys' },
];

export const LOCAL_SERVERS: Array<{ id: LocalProviderId; label: string; urlKey: 'ollama_url' | 'lmstudio_url' }> = [
  { id: 'ollama', label: 'Ollama', urlKey: 'ollama_url' },
  { id: 'lmstudio', label: 'LM Studio', urlKey: 'lmstudio_url' },
];
