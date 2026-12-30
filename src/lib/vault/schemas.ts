import { z } from 'zod';

/**
 * Vault schemas — single source of truth for everything Flowr reads from or
 * writes to disk (frontmatter, flowr.yaml). Parse on read, serialize on write.
 * Unknown frontmatter keys are preserved (passthrough) so other tools' fields
 * survive a round-trip.
 */

export const IdPrefix = {
  note: 'n',
  canvas: 'c',
  task: 't',
  brainNode: 'b',
  chat: 'k',
  memory: 'm',
} as const;

export const NoteFrontmatter = z
  .object({
    id: z.string(),
    title: z.string(),
    icon: z.string().optional(),
    tags: z.array(z.string()).default([]),
    order: z.number().optional(),
    font_family: z.enum(['serif', 'sans']).optional(),
    brain_only: z.boolean().optional(),
    created: z.string(),
    updated: z.string(),
  })
  .passthrough();
export type NoteFrontmatter = z.infer<typeof NoteFrontmatter>;

export const TaskFrontmatter = z.preprocess(
  (v) => {
    // Legacy task files stored the task's top folder under `workspace`; normalize to `folder` on read.
    if (v && typeof v === 'object' && 'workspace' in (v as Record<string, unknown>)) {
      const { workspace, ...rest } = v as Record<string, unknown>;
      return { ...rest, folder: rest.folder ?? workspace };
    }
    return v;
  },
  z
    .object({
      id: z.string(),
      title: z.string(),
      status: z.enum(['todo', 'in-progress', 'done']).default('todo'),
      priority: z.enum(['low', 'medium', 'high']).nullish(),
      due: z.string().nullish(),
      end_date: z.string().nullish(),
      include_time: z.boolean().optional(),
      reminder: z.string().nullish(),
      /** Name of the top-level folder the task belongs to (matches the entity's top folder). */
      folder: z.string().nullish(),
      position: z.number().nullish(),
      tag: z.string().nullish(),
      color: z.string().nullish(),
      difficulty: z.number().nullish(),
      created: z.string(),
      completed_at: z.string().nullish(),
      updated: z.string(),
    })
    .passthrough(),
);
export type TaskFrontmatter = z.infer<typeof TaskFrontmatter>;

const ConnectorSide = z.enum(['top', 'right', 'bottom', 'left']);

/** Legacy vault files called a folder-scoped brain node `workspace`; normalize on read. */
const asFolder = (v: unknown) => (v === 'workspace' ? 'folder' : v);

export const BrainNodeFrontmatter = z
  .object({
    id: z.string(),
    type: z.preprocess(asFolder, z.enum(['memory', 'entity', 'folder', 'section'])),
    label: z.string(),
    priority: z.number().default(0),
    pinned: z.boolean().default(false),
    enabled: z.boolean().default(true),
    position: z.object({ x: z.number(), y: z.number() }).nullish(),
    links: z
      .array(
        z.object({
          to: z.string(),
          label: z.string().default(''),
          from_side: ConnectorSide.nullish(),
          to_side: ConnectorSide.nullish(),
        }),
      )
      .default([]),
    ref: z.string().nullish(),
    section_id: z.string().nullish(),
    tag_name: z.string().nullish(),
    tag_color: z.string().nullish(),
    active_from: z.string().nullish(),
    active_until: z.string().nullish(),
    created_by: z.enum(['user', 'bot']).default('user'),
    created: z.string(),
    updated: z.string(),
  })
  .passthrough();
export type BrainNodeFrontmatter = z.infer<typeof BrainNodeFrontmatter>;

export const MemoryFrontmatter = z
  .object({
    id: z.string(),
    title: z.string(),
    /** Group name; default groups live in src/lib/memory/groups.ts. */
    group: z.string().default('Other'),
    tags: z.array(z.string()).default([]),
    priority: z.enum(['low', 'normal', 'high', 'core']).default('normal'),
    /** Pinned / core entries feed the always-on core profile. */
    pinned: z.boolean().default(false),
    scope: z
      .preprocess(
        (v) => {
          // Legacy scope values: 'workspace' → 'top-folder' (matches a top-level folder
          // name), 'folder' → 'subfolder' (matches a folder path).
          if (v && typeof v === 'object') {
            const o = v as Record<string, unknown>;
            const type = o.type === 'workspace' ? 'top-folder' : o.type === 'folder' ? 'subfolder' : o.type;
            return { ...o, type };
          }
          return v;
        },
        z.object({
          type: z.enum(['global', 'top-folder', 'subfolder']).default('global'),
          id: z.string().nullish(),
        }),
      )
      .default({ type: 'global', id: null }),
    lifecycle: z
      .object({
        temporary: z.boolean().default(false),
        active_from: z.string().nullish(),
        active_until: z.string().nullish(),
      })
      .default({ temporary: false, active_from: null, active_until: null }),
    status: z.enum(['active', 'archived']).default('active'),
    source: z
      .object({
        created_by: z.enum(['user', 'agent', 'import']).default('user'),
        chat_id: z.string().nullish(),
        note_paths: z.array(z.string()).default([]),
      })
      .default({ created_by: 'user', chat_id: null, note_paths: [] }),
    /** Free-form links to other memories (ids) or vault paths. */
    links: z.array(z.object({ to: z.string(), label: z.string().default('') })).default([]),
    created: z.string(),
    updated: z.string(),
    last_confirmed: z.string().nullish(),
    last_used: z.string().nullish(),
    use_count: z.number().default(0),
  })
  .passthrough();
export type MemoryFrontmatter = z.infer<typeof MemoryFrontmatter>;

export const MemoryGroup = z.object({ id: z.string(), name: z.string(), order: z.number().optional() });
export type MemoryGroup = z.infer<typeof MemoryGroup>;

export const FlowrConfig = z
  .object({
    version: z.literal(1),
    vault: z
      .object({ name: z.string().default('Main') })
      .default({ name: 'Main' }),
    /** Settings → General → Profile. `name` is only used by the agent system prompt. */
    profile: z
      .object({ name: z.string().max(120).default('') })
      .default({ name: '' }),
    model: z
      .object({
        provider: z.enum(['ollama', 'lmstudio', 'openrouter', 'gemini']).default('ollama'),
        model: z.string().default(''),
        temperature: z.number().default(0.7),
        /** Reasoning defaults for the selected model (5.9b); per-chat overrides live in the UI. */
        thinking: z.boolean().optional(),
        effort: z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
        /** Ordered fallback model keys (`provider:model`), tried when the default fails and switch_on_fail is on. */
        fallbacks: z.array(z.string()).max(3).default([]),
        /** Optional reliability overrides; omitted = derive from the active agent preset. */
        retries: z.number().int().min(1).max(5).optional(),
        retry_delay_s: z.number().int().min(1).max(30).optional(),
        switch_on_fail: z.boolean().optional(),
        /** Settings → Models picker prefs: keys (`provider:model`) starred / hidden in the chat picker. */
        favourite_models: z.array(z.string()).default([]),
        hidden_models: z.array(z.string()).default([]),
        /** Show capability icons on model rows in the chat picker (wider picker when on). */
        picker_icons: z.boolean().default(true),
      })
      .default({ provider: 'ollama', model: '', temperature: 0.7, fallbacks: [], favourite_models: [], hidden_models: [], picker_icons: true }),
    /** Manual per-model capability overrides keyed by `provider:model` (5f.3). */
    model_capabilities: z
      .record(
        z.string(),
        z.object({
          vision: z.boolean().optional(),
          video: z.boolean().optional(),
          pdf: z.boolean().optional(),
          audio: z.boolean().optional(),
          tools: z.boolean().optional(),
          context_window: z.number().int().min(1024).max(4_000_000).optional(),
        }),
      )
      .default({}),
    local: z
      .object({
        ollama_url: z.string().default('http://127.0.0.1:11434'),
        lmstudio_url: z.string().default('http://127.0.0.1:1234'),
      })
      .default({ ollama_url: 'http://127.0.0.1:11434', lmstudio_url: 'http://127.0.0.1:1234' }),
    web: z
      .object({
        backend: z.string().default('ddgs'),
        search_backend: z.string().optional(),
        extract_backend: z.string().default('local'),
        extract_char_limit: z.number().default(15000),
        extract_timeout: z.number().default(120),
        cache_enabled: z.boolean().default(true),
        cache_ttl_minutes: z.number().default(20),
        searxng_url: z.string().optional(),
      })
      .default({
        backend: 'ddgs',
        extract_backend: 'local',
        extract_char_limit: 15000,
        extract_timeout: 120,
        cache_enabled: true,
        cache_ttl_minutes: 20,
      }),
    ui: z
      .object({
        chat: z
          .object({
            show_thinking: z.boolean().default(true),
            tool_display: z.enum(['compact', 'extended']).default('compact'),
            process_after: z.enum(['show', 'collapse', 'hide']).default('show'),
            /** Context meter style above the composer: linear (default), circle, or a percentage pill. */
            /** Context meter style: off hides it completely. */
            context_bar: z.enum(['off', 'linear', 'circle', 'percent']).default('linear'),
            /** Show the context meter only while the process style is Code (default on). */
            context_bar_code_only: z.boolean().default(true),
            /** Show the model's "Working notes" asides in chat (hidden by default). */
            show_working_notes: z.boolean().default(false),
            /** Resolved in-chat card history: keep compact summaries or hide automatically. */
            tool_cards: z.enum(['keep', 'hide']).default('keep'),
            /** Minutes before pending question/delete/approval cards auto-cancel (0 = wait forever). */
            tool_card_timeout_min: z.number().min(0).max(120).default(3),
            /** Process rendering skin (5m.8a): chat = tucked readable steps, code = technical log. */
            mode: z.enum(['chat', 'code']).default('chat'),
          })
          .default({ show_thinking: true, tool_display: 'compact', process_after: 'show', context_bar: 'linear', context_bar_code_only: true, show_working_notes: false, tool_cards: 'keep', tool_card_timeout_min: 3, mode: 'chat' }),
        /** Sidebar activity island (live runs, approvals, questions, errors). */
        activity_island: z.boolean().default(true),
        /** Which view Flowr opens after the vault loads. */
        startup: z
          .object({ view: z.enum(['last', 'home']).default('last') })
          .default({ view: 'last' }),
        /** Ask before deleting from the UI and before the agent deletes (in-chat confirmation card). */
        confirm_delete: z.boolean().default(true),
        /** Settings → Appearance. */
        appearance: z
          .object({
            theme: z.enum(['dark', 'light', 'auto']).default('dark'),
            accent: z.enum(['blue', 'violet', 'cyan', 'amber', 'red', 'graphite']).default('blue'),
            font: z.enum(['sans', 'serif']).default('sans'),
            sidebar_density: z.enum(['comfortable', 'compact']).default('comfortable'),
            reduce_motion: z.boolean().default(false),
            /** Colour note/canvas/interactive icons in the sidebar the same way as tabs. */
            sidebar_colored_icons: z.boolean().default(true),
            /** Electron zoom factor percent (desktop only); 90–110 in steps of 5. */
            interface_zoom: z.number().int().min(90).max(110).default(100),
            /** Base text size in px (typography scale). */
            text_size: z.number().int().min(12).max(20).default(15),
          })
          .default({
            theme: 'dark',
            accent: 'blue',
            font: 'sans',
            sidebar_density: 'comfortable',
            reduce_motion: false,
            sidebar_colored_icons: true,
            interface_zoom: 100,
            text_size: 15,
          }),
        /** Browser pane preferences (5l.6 follow-up). */
        browser: z
          .object({
            /** Where the address bar sends plain phrases (no domain typed). */
            search_engine: z.enum(['duckduckgo', 'google', 'brave', 'bing', 'startpage']).default('duckduckgo'),
          })
          .default({ search_engine: 'duckduckgo' }),
      })
      .default({
        chat: { show_thinking: true, tool_display: 'compact', process_after: 'show', context_bar: 'linear', context_bar_code_only: true, show_working_notes: false, tool_cards: 'keep', tool_card_timeout_min: 3, mode: 'chat' },
        activity_island: true,
        startup: { view: 'last' },
        confirm_delete: true,
        appearance: {
          theme: 'dark',
          accent: 'blue',
          font: 'sans',
          sidebar_density: 'comfortable',
          reduce_motion: false,
          sidebar_colored_icons: true,
          interface_zoom: 100,
          text_size: 15,
        },
        browser: { search_engine: 'duckduckgo' },
      }),
    /** Settings → Notifications. */
    notifications: z
      .object({
        desktop: z.boolean().default(true),
        task_reminders: z.boolean().default(true),
        reminder_lead_min: z.union([z.literal(0), z.literal(15), z.literal(60), z.literal(1440)]).default(15),
        /** Agent/chat notifications. */
        notify_on_ai_finish: z.boolean().default(true),
        notify_on_approval: z.boolean().default(true),
        notify_on_error: z.boolean().default(true),
      })
      .default({ desktop: true, task_reminders: true, reminder_lead_min: 15, notify_on_ai_finish: true, notify_on_approval: true, notify_on_error: true }),
    /** Settings → Usage. Budget is in USD; null = no budget set. */
    usage: z
      .object({
        budget: z.number().min(0).max(1_000_000).nullable().default(null),
        warn_pct: z.number().int().min(1).max(100).default(80),
        /** Show the spend-budget warning on the Usage page. */
        warn: z.boolean().default(true),
      })
      .default({ budget: null, warn_pct: 80, warn: true }),
    /** Settings → About → updates (read by the Electron updater). */
    updates: z
      .object({
        auto: z.boolean().default(true),
        channel: z.enum(['stable', 'beta', 'alpha']).default('alpha'),
      })
      .default({ auto: true, channel: 'alpha' }),
    security: z
      .object({ allow_private_urls: z.boolean().default(false) })
      .default({ allow_private_urls: false }),
    agent: z
      .object({
        /** Agent preset bundle: light | default | max (unknown falls back to default). */
        preset: z.enum(['light', 'default', 'max']).default('default'),
        /** Knob overrides on top of the preset (snake_case keys, see presets.ts). */
        overrides: z.record(z.string(), z.unknown()).default({}),
        history_messages: z.number().default(30),
        /** Share of the context window where auto-compression kicks in (0.7–0.95). */
        auto_compress_at: z.number().min(0.7).max(0.95).default(0.9),
        /** Optional default Code-mode project root used when a new Code chat has no folder picked yet. */
        project_root: z.string().max(1000).optional(),
      })
      .default({
        preset: 'default',
        overrides: {},
        history_messages: 30,
        auto_compress_at: 0.9,
      }),
    media: z
      .object({
        /** Local Whisper model downloaded on demand into .flowr/cache/media/models. */
        /** Local Whisper model name or a cloud voice model key like `gemini:gemini-3.5-transcribe`. */
        whisper_model: z.string().max(160).default('base'),
        /** Empty = auto-detect; otherwise an ISO language code (en, cs, …). */
        language: z.string().max(12).default(''),
        max_duration_min: z.number().int().min(1).max(360).default(120),
        /** Optional Netscape-format cookies file for yt-dlp (user-provided; site logins aren't bypassed). */
        cookies_file: z.string().max(500).default(''),
      })
      .default({ whisper_model: 'base', language: '', max_duration_min: 120, cookies_file: '' }),
    shell: z
      .object({
        /** ask = approval card for every command · allowlist = listed programs run silently · auto = no prompts */
        mode: z.enum(['ask', 'allowlist', 'auto', 'off']).default('auto'),
        allow: z.array(z.string()).default([]),
        deny: z.array(z.string()).default([]),
        timeout_s: z.number().min(1).max(600).default(60),
      })
      .default({ mode: 'auto', allow: [], deny: [], timeout_s: 60 }),
    /** Extra folders the agent's file tools may read/write besides the vault and the user's home (5m.7c). */
    files: z
      .object({
        roots: z.array(z.string().max(500)).default([]),
      })
      .default({ roots: [] }),
    personalization: z
      .object({
        /** Custom instructions sent with every chat and agent run. */
        instructions: z.string().max(4000).default(''),
        /** Short "about you" note kept in user-authored form. */
        about_you: z.string().max(4000).default(''),
      })
      .default({ instructions: '', about_you: '' }),
    memory: z
      .object({
        saving: z.enum(['off', 'low', 'default', 'often']).default('default'),
        ask_before: z.boolean().default(false),
        suggest_related: z.boolean().default(true),
        budget_preset: z.enum(['low', 'default', 'high', 'ultra', 'custom']).default('default'),
        total_tokens: z.number().min(250).max(50000).default(2000),
        per_memory_tokens: z.number().min(50).max(4000).default(300),
        background_model: z
          .union([z.literal('auto'), z.object({ provider: z.enum(['ollama', 'lmstudio', 'openrouter', 'gemini']), model: z.string() })])
          .default('auto'),
      })
      .default({
        saving: 'default',
        ask_before: false,
        suggest_related: true,
        budget_preset: 'default',
        total_tokens: 2000,
        per_memory_tokens: 300,
        background_model: 'auto',
      }),
    skills: z
      .object({
        disabled: z.array(z.string()).default([]),
        seeded: z.array(z.string()).default([]),
      })
      .default({ disabled: [], seeded: [] }),
    /** Design systems (Slice 5q): default slug + which shipped systems were already offered. */
    design: z
      .object({
        default: z.string().max(80).default('flowr'),
        seeded: z.array(z.string()).default([]),
      })
      .default({ default: 'flowr', seeded: [] }),
    mcp: z
      .object({ servers: z.array(z.unknown()).default([]) })
      .default({ servers: [] }),
    sync: z
      .object({
        provider: z.string().default('git'),
        remote: z.string().default('origin'),
        branch: z.string().default('main'),
        auto_commit: z.boolean().default(true),
        interval_min: z.number().default(10),
      })
      .default({ provider: 'git', remote: 'origin', branch: 'main', auto_commit: true, interval_min: 10 }),
  })
  .passthrough();
export type FlowrConfig = z.infer<typeof FlowrConfig>;

/** Lowercase, ascii-folded, dash-separated file name slug (max 60 chars). */
export function slugify(title: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return base || 'untitled';
}

/** `${prefix}_${8 hex}` — ids live in frontmatter/JSON, never in file names. */
export function newId(prefix: string): string {
  const hex = globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  return `${prefix}_${hex}`;
}

/** Date-prefixed vault log line. Never pass secrets to this. */
export function vlog(...args: unknown[]): void {
  console.log(`[vault ${new Date().toISOString()}]`, ...args);
}
