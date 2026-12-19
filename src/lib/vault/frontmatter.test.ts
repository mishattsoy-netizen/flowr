import { describe, it, expect } from 'vitest';
import {
  NoteFrontmatter,
  TaskFrontmatter,
  BrainNodeFrontmatter,
  FlowrConfig,
  type NoteFrontmatter as NoteFrontmatterT,
  type TaskFrontmatter as TaskFrontmatterT,
  type BrainNodeFrontmatter as BrainNodeFrontmatterT,
} from './schemas';
import type { z } from 'zod';
import { parseMd, serializeMd, VaultParseError } from './frontmatter';

const note: NoteFrontmatterT = NoteFrontmatter.parse({
  id: 'n_1a2b3c4d',
  title: 'Project kickoff',
  icon: 'Folder',
  tags: ['flowr', 'ui'],
  order: 1.5,
  font_family: 'sans',
  created: '2026-12-19T10:00:00Z',
  updated: '2026-12-19T11:30:00Z',
});

const task: TaskFrontmatterT = TaskFrontmatter.parse({
  id: 't_0f0f0f0f',
  title: 'Write vault core',
  status: 'in-progress',
  priority: 'high',
  due: '2026-12-25',
  position: 2,
  tag: 'vault',
  created: '2026-12-19T10:00:00Z',
  updated: '2026-12-19T12:00:00Z',
});

const node: BrainNodeFrontmatterT = BrainNodeFrontmatter.parse({
  id: 'b_abc12345',
  type: 'memory',
  label: 'How I like to work',
  priority: 2,
  pinned: true,
  position: { x: 120, y: 80 },
  links: [{ to: 'b_def67890', label: 'relates to', from_side: 'right', to_side: 'left' }],
  tag_name: 'identity',
  tag_color: '#3d7a5a',
  created: '2026-12-19T10:00:00Z',
  updated: '2026-12-19T10:00:00Z',
});

describe('parseMd / serializeMd', () => {
  it('round-trips every schema', () => {
    const cases: Array<[z.ZodTypeAny, unknown, string, string]> = [
      [NoteFrontmatter, note, '# Heading\n\nSome *body* text.\n', 'note.md'],
      [TaskFrontmatter, task, 'Task body\n', 'task.md'],
      [BrainNodeFrontmatter, node, '## What I value\n\n- craft\n- honesty\n', 'brain.md'],
      [
        FlowrConfig,
        FlowrConfig.parse({ version: 1, model: { provider: 'openrouter', model: 'x/y' } }),
        '',
        'flowr.yaml',
      ],
    ];
    for (const [schema, data, body, file] of cases) {
      const md = serializeMd(data, body);
      expect(md.startsWith('---\n')).toBe(true);
      const parsed = parseMd(md, schema, file);
      expect(parsed.data).toEqual(data);
      expect(parsed.body).toBe(body.trimEnd() + (body.trimEnd() ? '\n' : ''));
      expect(parsed.raw).toBe(md);
      // serializing the parsed result again is byte-identical
      expect(serializeMd(parsed.data, parsed.body)).toBe(md);
    }
  });

  it('never confuses a body "---" divider with the frontmatter fence', () => {
    const body = '---\nnot: frontmatter\n---\nafter divider\n';
    const md = serializeMd(note, body);
    const parsed = parseMd(md, NoteFrontmatter, 'divider.md');
    expect(parsed.data.title).toBe('Project kickoff');
    expect(parsed.body).toBe(body);
    expect(parsed.body.startsWith('---')).toBe(true);
  });

  it('accepts CRLF input and a BOM, and returns a LF body', () => {
    const md = serializeMd(note, 'line one\nline two\n').replace(/\n/g, '\r\n');
    const parsed = parseMd('\uFEFF' + md, NoteFrontmatter, 'crlf.md');
    expect(parsed.data).toEqual(note);
    expect(parsed.body).toBe('line one\nline two\n');
  });

  it('keeps unknown frontmatter keys through a round-trip', () => {
    const withExtra = { ...note, aliases: ['kickoff', 'start'], nested: { a: 1, b: [true, 'x'] } } as NoteFrontmatterT;
    const md = serializeMd(withExtra, 'body\n');
    const parsed = parseMd(md, NoteFrontmatter, 'extra.md');
    const extra = parsed.data as unknown as Record<string, unknown>;
    expect(extra.aliases).toEqual(['kickoff', 'start']);
    expect(extra.nested).toEqual({ a: 1, b: [true, 'x'] });
  });

  it('omits undefined optional fields when serializing', () => {
    const md = serializeMd({ ...note, icon: undefined, font_family: undefined }, '');
    expect(md).not.toContain('icon');
    expect(md).not.toContain('font_family');
  });

  it('does not line-wrap long values (clean git diffs)', () => {
    const long = 'word '.repeat(60).trim();
    const md = serializeMd({ ...note, description: long } as NoteFrontmatterT, '');
    const fmLines = md.split('\n');
    expect(fmLines.some((l) => l.includes(long))).toBe(true);
  });

  it('normalizes leading blank lines in the body and trims trailing whitespace on serialize', () => {
    const md = serializeMd(note, '\n\n\nhello\n\n\n');
    expect(md.endsWith('\n\nhello\n')).toBe(true);
    const parsed = parseMd('---\nid: x\n---\n\n\n\nhello\n', NoteFrontmatter.partial(), 'x.md');
    expect(parsed.body).toBe('hello\n');
  });

  it('throws VaultParseError with the file path on invalid YAML', () => {
    const raw = '---\ntitle: [unclosed\nid: n_1\n---\n\nbody\n';
    let err: unknown;
    try {
      parseMd(raw, NoteFrontmatter, 'notes/Flowr/broken.md');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(VaultParseError);
    expect((err as VaultParseError).file).toBe('notes/Flowr/broken.md');
    expect((err as VaultParseError).message).toContain('notes/Flowr/broken.md');
    expect((err as VaultParseError).message).toMatch(/invalid YAML/i);
  });

  it('throws VaultParseError when the frontmatter fails the schema (names the field)', () => {
    const raw = '---\nid: n_1\ncreated: c\nupdated: u\n---\n\nbody\n';
    let err: unknown;
    try {
      parseMd(raw, NoteFrontmatter, 'notes/no-title.md');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(VaultParseError);
    expect((err as VaultParseError).message).toContain('notes/no-title.md');
    expect((err as VaultParseError).message).toContain('title');
  });

  it('throws VaultParseError when there is no leading fence or the frontmatter is not a mapping', () => {
    expect(() => parseMd('# just a heading\n', NoteFrontmatter, 'a.md')).toThrow(VaultParseError);
    expect(() => parseMd('---\n- a\n- b\n---\n\nbody\n', NoteFrontmatter, 'b.md')).toThrow(
      VaultParseError,
    );
    expect(() => parseMd('---\n---\n\nbody\n', NoteFrontmatter, 'c.md')).toThrow(VaultParseError);
  });

  it('VaultParseError carries name, file and reason', () => {
    const e = new VaultParseError('boom', 'x.md');
    expect(e.name).toBe('VaultParseError');
    expect(e.file).toBe('x.md');
    expect(e.message).toBe('x.md: boom');
    expect(new VaultParseError('boom').message).toBe('boom');
  });
});

