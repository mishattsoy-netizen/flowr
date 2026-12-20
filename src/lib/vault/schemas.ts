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

export const TaskFrontmatter = z
  .object({
    id: z.string(),
    title: z.string(),
    status: z.enum(['todo', 'in-progress', 'done']).default('todo'),
    priority: z.enum(['low', 'medium', 'high']).nullish(),
    due: z.string().nullish(),
    end_date: z.string().nullish(),
    include_time: z.boolean().optional(),
    reminder: z.string().nullish(),
    workspace: z.string().nullish(),
    position: z.number().nullish(),
    tag: z.string().nullish(),
    color: z.string().nullish(),
    difficulty: z.number().nullish(),
    created: z.string(),
    completed_at: z.string().nullish(),
    updated: z.string(),
  })
  .passthrough();
export type TaskFrontmatter = z.infer<typeof TaskFrontmatter>;

const ConnectorSide = z.enum(['top', 'right', 'bottom', 'left']);

export const BrainNodeFrontmatter = z
  .object({
    id: z.string(),
    type: z.enum(['memory', 'entity', 'workspace', 'section']),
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

export const FlowrConfig = z
  .object({
    version: z.literal(1),
    vault: z
      .object({ name: z.string().default('Main') })
      .default({ name: 'Main' }),
    model: z
      .object({
        provider: z.enum(['ollama', 'lmstudio', 'openrouter', 'gemini']).default('ollama'),
        model: z.string().default(''),
        temperature: z.number().default(0.7),
        /** Reasoning defaults for the selected model (5.9b); per-chat overrides live in the UI. */
        thinking: z.boolean().optional(),
        effort: z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
      })
      .default({ provider: 'ollama', model: '', temperature: 0.7 }),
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
            context_bar: z.enum(['linear', 'circle', 'percent']).default('linear'),
          })
          .default({ show_thinking: true, tool_display: 'compact', process_after: 'show', context_bar: 'linear' }),
      })
      .default({ chat: { show_thinking: true, tool_display: 'compact', process_after: 'show', context_bar: 'linear' } }),
    security: z
      .object({ allow_private_urls: z.boolean().default(false) })
      .default({ allow_private_urls: false }),
    agent: z
      .object({
        /** Agent preset bundle: light | default | max (unknown falls back to default). */
        preset: z.enum(['light', 'default', 'max']).default('default'),
        /** Knob overrides on top of the preset (snake_case keys, see presets.ts). */
        overrides: z.record(z.string(), z.unknown()).default({}),
        max_hops: z.number().default(8),
        history_messages: z.number().default(30),
        confirm_writes: z.boolean().default(false),
        /** Share of the context window where auto-compression kicks in (0.7–0.95). */
        auto_compress_at: z.number().min(0.7).max(0.95).default(0.9),
      })
      .default({
        preset: 'default',
        overrides: {},
        max_hops: 8,
        history_messages: 30,
        confirm_writes: false,
        auto_compress_at: 0.9,
      }),
    shell: z
      .object({
        /** ask = approval card for every command · allowlist = listed programs run silently · auto = no prompts */
        mode: z.enum(['ask', 'allowlist', 'auto']).default('ask'),
        allow: z.array(z.string()).default([]),
        deny: z.array(z.string()).default([]),
        timeout_s: z.number().min(1).max(600).default(60),
      })
      .default({ mode: 'ask', allow: [], deny: [], timeout_s: 60 }),
    skills: z
      .object({ dirs: z.array(z.string()).default(['skills']) })
      .default({ dirs: ['skills'] }),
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
