import { describe, it, expect, vi } from 'vitest';
import {
  IdPrefix,
  NoteFrontmatter,
  TaskFrontmatter,
  BrainNodeFrontmatter,
  FlowrConfig,
  slugify,
  newId,
  vlog,
} from './schemas';

describe('NoteFrontmatter', () => {
  it('parses a minimal note and defaults tags to []', () => {
    const n = NoteFrontmatter.parse({
      id: 'n_1a2b3c4d',
      title: 'Hello',
      created: '2026-12-19T10:00:00Z',
      updated: '2026-12-19T10:00:00Z',
    });
    expect(n.tags).toEqual([]);
    expect(n.title).toBe('Hello');
  });

  it('keeps unknown frontmatter fields (passthrough)', () => {
    const n = NoteFrontmatter.parse({
      id: 'n_1',
      title: 'T',
      created: 'c',
      updated: 'u',
      custom_field: 42,
      another: { nested: true },
    }) as Record<string, unknown>;
    expect(n.custom_field).toBe(42);
    expect(n.another).toEqual({ nested: true });
  });

  it('rejects a note without title', () => {
    expect(() =>
      NoteFrontmatter.parse({ id: 'n_1', created: 'c', updated: 'u' }),
    ).toThrow();
  });

  it('rejects an unknown font_family', () => {
    expect(() =>
      NoteFrontmatter.parse({
        id: 'n_1',
        title: 'T',
        created: 'c',
        updated: 'u',
        font_family: 'comic-sans',
      }),
    ).toThrow();
  });

  it('accepts all optional fields', () => {
    const n = NoteFrontmatter.parse({
      id: 'n_1',
      title: 'T',
      icon: 'Folder',
      tags: ['flowr', 'ui'],
      order: 2.5,
      font_family: 'serif',
      brain_only: true,
      created: 'c',
      updated: 'u',
    });
    expect(n.icon).toBe('Folder');
    expect(n.tags).toEqual(['flowr', 'ui']);
    expect(n.order).toBe(2.5);
    expect(n.font_family).toBe('serif');
    expect(n.brain_only).toBe(true);
  });
});

describe('TaskFrontmatter', () => {
  const base = { id: 't_1', title: 'Do it', created: 'c', updated: 'u' };

  it('defaults status to todo', () => {
    expect(TaskFrontmatter.parse(base).status).toBe('todo');
  });

  it('accepts the three stored statuses and rejects computed ones', () => {
    for (const status of ['todo', 'in-progress', 'done'] as const) {
      expect(TaskFrontmatter.parse({ ...base, status }).status).toBe(status);
    }
    for (const status of ['today', 'overdue', 'completed']) {
      expect(() => TaskFrontmatter.parse({ ...base, status })).toThrow();
    }
  });

  it('accepts nullish due/priority and full optional fields', () => {
    const t = TaskFrontmatter.parse({
      ...base,
      status: 'in-progress',
      priority: 'high',
      due: '2026-12-20',
      end_date: '2026-12-22',
      include_time: true,
      reminder: '2026-12-20T09:00:00Z',
      workspace: 'Flowr',
      position: 3.5,
      tag: 'ui',
      color: '#ff0000',
      difficulty: 2,
      completed_at: null,
      extra: 'kept',
    }) as Record<string, unknown>;
    expect(t.priority).toBe('high');
    expect(t.due).toBe('2026-12-20');
    expect(t.position).toBe(3.5);
    expect(t.extra).toBe('kept');

    const bare = TaskFrontmatter.parse({ ...base, due: null, priority: null });
    expect(bare.due).toBeNull();
    expect(bare.priority).toBeNull();
  });

  it('rejects unknown priority', () => {
    expect(() => TaskFrontmatter.parse({ ...base, priority: 'urgent' })).toThrow();
  });
});

describe('BrainNodeFrontmatter', () => {
  const base = {
    id: 'b_1',
    type: 'memory' as const,
    label: 'Personal Identity',
    created: 'c',
    updated: 'u',
  };

  it('applies defaults', () => {
    const n = BrainNodeFrontmatter.parse(base);
    expect(n.priority).toBe(0);
    expect(n.pinned).toBe(false);
    expect(n.enabled).toBe(true);
    expect(n.links).toEqual([]);
    expect(n.created_by).toBe('user');
  });

  it('parses links with optional sides', () => {
    const n = BrainNodeFrontmatter.parse({
      ...base,
      links: [
        { to: 'b_2', label: 'relates to', from_side: 'right', to_side: 'left' },
        { to: 'b_3' },
      ],
    });
    expect(n.links).toHaveLength(2);
    expect(n.links[0].to_side).toBe('left');
    expect(n.links[1].label).toBe('');
  });

  it('accepts the folder node type and normalizes legacy workspace nodes to folder', () => {
    expect(BrainNodeFrontmatter.parse({ ...base, type: 'folder' }).type).toBe('folder');
    expect(BrainNodeFrontmatter.parse({ ...base, type: 'workspace' }).type).toBe('folder');
  });

  it('rejects a link without to, bad side, bad type, bad position', () => {
    expect(() => BrainNodeFrontmatter.parse({ ...base, links: [{ label: 'x' }] })).toThrow();
    expect(() =>
      BrainNodeFrontmatter.parse({ ...base, links: [{ to: 'b_2', from_side: 'middle' }] }),
    ).toThrow();
    expect(() => BrainNodeFrontmatter.parse({ ...base, type: 'note' })).toThrow();
    expect(() => BrainNodeFrontmatter.parse({ ...base, position: { x: 1 } })).toThrow();
  });

  it('accepts position, ref, tag, lifecycle and keeps unknown keys', () => {
    const n = BrainNodeFrontmatter.parse({
      ...base,
      position: { x: 242, y: 118 },
      ref: 'n_1',
      section_id: 'b_0',
      tag_name: 'identity',
      tag_color: '#3d7a5a',
      active_from: '2026-01-01',
      active_until: null,
      created_by: 'bot',
      extra: 1,
    }) as Record<string, unknown>;
    expect(n.position).toEqual({ x: 242, y: 118 });
    expect(n.created_by).toBe('bot');
    expect(n.extra).toBe(1);
  });
});

describe('FlowrConfig', () => {
  it('fills every default from { version: 1 }', () => {
    const c = FlowrConfig.parse({ version: 1 });
    expect(c.vault.name).toBe('Main');
    expect(c.model.provider).toBe('ollama');
    expect(c.local.ollama_url).toBe('http://127.0.0.1:11434');
    expect(c.local.lmstudio_url).toBe('http://127.0.0.1:1234');
    expect(c.model.model).toBe('');
    expect(c.model.temperature).toBe(0.7);
    expect(c.web.backend).toBe('ddgs');
    expect(c.web.extract_backend).toBe('local');
    expect(c.web.extract_char_limit).toBe(15000);
    expect(c.web.extract_timeout).toBe(120);
    expect(c.web.cache_enabled).toBe(true);
    expect(c.web.cache_ttl_minutes).toBe(20);
    expect(c.agent.history_messages).toBe(30);
    expect(c.profile.name).toBe('');
    expect(c.ui.startup.view).toBe('last');
    expect(c.ui.confirm_delete).toBe(true);
    expect(c.ui.appearance).toEqual({
      theme: 'dark',
      accent: 'blue',
      font: 'sans',
      sidebar_density: 'comfortable',
      reduce_motion: false,
      sidebar_colored_icons: true,
      interface_zoom: 100,
      text_size: 15,
    });
    expect(c.notifications).toEqual({ desktop: true, task_reminders: true, reminder_lead_min: 15, notify_on_ai_finish: true, notify_on_approval: true, notify_on_error: true });
    expect(c.usage).toEqual({ budget: null, warn_pct: 80, warn: true });
    expect(c.updates).toEqual({ auto: true, channel: 'alpha' });
    expect('max_hops' in c.agent).toBe(false);
    expect('confirm_writes' in c.agent).toBe(false);
    expect('dirs' in c.skills).toBe(false);
    expect(c.mcp.servers).toEqual([]);
    expect(c.sync.provider).toBe('git');
    expect(c.sync.remote).toBe('origin');
    expect(c.sync.branch).toBe('main');
    expect(c.sync.auto_commit).toBe(true);
    expect(c.sync.interval_min).toBe(10);
  });

  it('merges partial overrides with nested defaults', () => {
    const c = FlowrConfig.parse({
      version: 1,
      model: { provider: 'openrouter', model: 'deepseek/x' },
      web: { extract_char_limit: 8000, searxng_url: 'http://localhost:8888' },
    });
    expect(c.model.provider).toBe('openrouter');
    expect(c.model.model).toBe('deepseek/x');
    expect(c.model.temperature).toBe(0.7);
    expect(c.web.extract_char_limit).toBe(8000);
    expect(c.web.backend).toBe('ddgs');
    expect(c.web.searxng_url).toBe('http://localhost:8888');
  });

  it('rejects wrong version and unknown provider', () => {
    expect(() => FlowrConfig.parse({ version: 2 })).toThrow();
    expect(() =>
      FlowrConfig.parse({ version: 1, model: { provider: 'anthropic' } }),
    ).toThrow();
  });
});

describe('slugify', () => {
  it('lowercases, ascii-folds and dashes', () => {
    expect(slugify('Hello, World! / test')).toBe('hello-world-test');
    expect(slugify('Příliš žluťoučký kůň')).toBe('prilis-zlutoucky-kun');
    expect(slugify('  spaced   out  ')).toBe('spaced-out');
    expect(slugify('C++ & Rust')).toBe('c-rust');
  });

  it('falls back to untitled', () => {
    expect(slugify('')).toBe('untitled');
    expect(slugify('---')).toBe('untitled');
    expect(slugify('🎉🎉')).toBe('untitled');
  });

  it('caps at 60 chars without a trailing dash', () => {
    const s = slugify('a '.repeat(80) + 'end');
    expect(s.length).toBeLessThanOrEqual(60);
    expect(s.endsWith('-')).toBe(false);
    expect(s).toBe('a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a');
  });
});

describe('newId', () => {
  it('builds prefix_8hex for every known prefix', () => {
    for (const p of Object.values(IdPrefix)) {
      expect(newId(p)).toMatch(new RegExp(`^${p}_[0-9a-f]{8}$`));
    }
  });

  it('generates unique ids', () => {
    const ids = new Set(Array.from({ length: 200 }, () => newId('n')));
    expect(ids.size).toBe(200);
  });
});

describe('vlog', () => {
  it('logs with a [vault timestamp] prefix', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vlog('hello', 1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0][0])).toMatch(/^\[vault /);
    expect(spy.mock.calls[0].slice(1)).toEqual(['hello', 1]);
    spy.mockRestore();
  });
});
