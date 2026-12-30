import { describe, it, expect } from 'vitest';
import type { TreeEntry, TaskEntity } from '@/lib/vault/repo';
import type { AppTask, EditorBlock, Entity } from './store.types';
import {
  appTaskDiff,
  appTaskToCreateInput,
  applyCanvasBackground,
  buildTaskBody,
  canvasBackgroundOf,
  folderEntityId,
  folderPathOf,
  parentPathOf,
  parseTaskBody,
  taskToAppTask,
  treeToEntities,
} from './vaultMappers';

const byId = (entities: Entity[]) => new Map(entities.map((e) => [e.id, e]));

describe('treeToEntities', () => {
  const tree: TreeEntry[] = [
    { path: 'notes/Flowr', parent: 'notes', kind: 'folder', id: null, title: 'Flowr' },
    { path: 'notes/Flowr/Security', parent: 'notes/Flowr', kind: 'folder', id: null, title: 'Security' },
    { path: 'notes/Flowr/a.md', parent: 'notes/Flowr', kind: 'note', id: 'n_aaaaaaaa', title: 'Note A' },
    { path: 'notes/Flowr/Security/b.md', parent: 'notes/Flowr/Security', kind: 'note', id: 'n_bbbbbbbb', title: 'Note B' },
    { path: 'notes/Flowr/c.flowr.json', parent: 'notes/Flowr', kind: 'canvas', id: 'c_cccccccc', title: 'Canvas C' },
    { path: 'notes/root.md', parent: 'notes', kind: 'note', id: 'n_dddddddd', title: 'Root Note' },
  ];

  it('maps every vault directory to a folder entity; top-level folders have no parent', () => {
    const entities = treeToEntities(tree, 1234);
    const ws = entities.find((e) => e.id === 'folder:notes/Flowr')!;
    expect(ws).toMatchObject({
      title: 'Flowr',
      type: 'folder',
      parentId: null,
      filePath: 'notes/Flowr',
      lastModified: 1234,
      syncMode: 'local-only',
    });
    const sec = entities.find((e) => e.id === 'folder:notes/Flowr/Security')!;
    expect(sec).toMatchObject({ title: 'Security', type: 'folder', parentId: 'folder:notes/Flowr', filePath: 'notes/Flowr/Security' });
  });

  it('maps notes and canvases with vault ids and folder parents', () => {
    const entities = treeToEntities(tree);
    const a = entities.find((e) => e.id === 'n_aaaaaaaa')!;
    expect(a).toMatchObject({ type: 'note', title: 'Note A', parentId: 'folder:notes/Flowr', filePath: 'notes/Flowr/a.md', content: [] });
    const b = entities.find((e) => e.id === 'n_bbbbbbbb')!;
    expect(b.parentId).toBe('folder:notes/Flowr/Security');
    const c = entities.find((e) => e.id === 'c_cccccccc')!;
    expect(c).toMatchObject({ type: 'canvas', title: 'Canvas C', parentId: 'folder:notes/Flowr' });
    const root = entities.find((e) => e.id === 'n_dddddddd')!;
    expect(root.parentId).toBeNull();
    expect(entities).toHaveLength(6);
    expect(new Set(entities.map((e) => e.sortOrder)).size).toBe(6);
  });

  it('uses real per-file edited times so notes, canvases and pages sort together by recency', () => {
    // Regression: every entry used to get the same `now`, so "recently edited" left canvases and
    // interactive pages mixed with notes at arbitrary positions.
    const stamped: TreeEntry[] = [
      { path: 'notes/Flowr', parent: 'notes', kind: 'folder', id: null, title: 'Flowr', updated: 500 },
      { path: 'notes/Flowr/a.md', parent: 'notes/Flowr', kind: 'note', id: 'n_aaaaaaaa', title: 'Note A', updated: 100 },
      { path: 'notes/Flowr/c.flowr.json', parent: 'notes/Flowr', kind: 'canvas', id: 'c_cccccccc', title: 'Canvas C', updated: 400 },
      { path: 'notes/Flowr/p.page.html', parent: 'notes/Flowr', kind: 'page', id: 'p_pppppppp', title: 'Page P', updated: 300 },
    ];
    const entities = treeToEntities(stamped, 9999);
    expect(byId(entities).get('n_aaaaaaaa')!.lastModified).toBe(100);
    expect(byId(entities).get('c_cccccccc')!.lastModified).toBe(400);
    expect(byId(entities).get('p_pppppppp')!.lastModified).toBe(300);
    expect(byId(entities).get('folder:notes/Flowr')!.lastModified).toBe(500);
    const recent = [...entities].sort((a, b) => b.lastModified - a.lastModified).map((e) => e.type);
    expect(recent).toEqual(['folder', 'canvas', 'page', 'note']);
  });
});

describe('parentPathOf / folderPathOf', () => {
  const entities = treeToEntities([
    { path: 'notes/Flowr', parent: 'notes', kind: 'folder', id: null, title: 'Flowr' },
    { path: 'notes/Flowr/Security', parent: 'notes/Flowr', kind: 'folder', id: null, title: 'Security' },
  ]);
  const map = byId(entities);

  it('resolves the vault folder for a new entity from its parent chain', () => {
    expect(parentPathOf({ parentId: null }, map)).toBe('notes');
    expect(parentPathOf({ parentId: 'folder:notes/Flowr' }, map)).toBe('notes/Flowr');
    expect(parentPathOf({ parentId: 'folder:notes/Flowr/Security' }, map)).toBe('notes/Flowr/Security');
  });

  it('falls back to slugged titles for folders created locally (no filePath yet)', () => {
    const local: Entity = {
      id: 'folder:local-1',
      title: 'Design Docs!',
      type: 'folder',
      parentId: 'folder:notes/Flowr',
      lastModified: 0,
      pairedEntityId: null,
      syncMode: 'local-only',
    };
    const withLocal = byId([...entities, local]);
    expect(parentPathOf({ parentId: local.id }, withLocal)).toBe('notes/Flowr/design-docs');
    expect(folderPathOf(local, withLocal)).toBe('notes/Flowr/design-docs');
    expect(folderPathOf(withLocal.get('folder:notes/Flowr')!, withLocal)).toBe('notes/Flowr');
  });
});

describe('canvas mappers', () => {
  it('round-trips background fields through the entity', () => {
    const base: Entity = {
      id: 'c_1',
      title: 'C',
      type: 'canvas',
      parentId: null,
      lastModified: 0,
      pairedEntityId: null,
      syncMode: 'local-only',
    };
    const bg = { color: '#141414', opacity: 1, pattern: 'dots' as const, patternOpacity: 0.4, patternColor: '#ffffff' };
    const withBg = applyCanvasBackground(base, bg);
    expect(withBg).toMatchObject({
      canvasBgColor: '#141414',
      canvasBgOpacity: 1,
      canvasPattern: 'dots',
      canvasPatternOpacity: 0.4,
      canvasPatternColor: '#ffffff',
    });
    expect(canvasBackgroundOf(withBg)).toEqual(bg);
    expect(canvasBackgroundOf(base)).toEqual({});
  });

});

const taskEntity = (over: Partial<TaskEntity> = {}): TaskEntity => ({
  id: 't_11112222',
  title: 'Ship vault',
  status: 'in-progress',
  priority: 'high',
  due: '2026-12-30',
  end_date: null,
  workspace: null,
  position: 2,
  tag: 'vault',
  color: null,
  difficulty: null,
  created: '2026-12-19T10:00:00.000Z',
  completed_at: null,
  updated: '2026-12-19T11:00:00.000Z',
  path: 'tasks/ship-vault.md',
  body: 'Top line\n\nSecond line\n\n- [ ] first step\n- [x] second step\n',
  ...over,
} as TaskEntity);

describe('task mappers', () => {
  it('parseTaskBody splits description from checklist subtasks', () => {
    const { description, subtasks } = parseTaskBody('Intro\nmore\n- [ ] todo\n- [x] done\n  * [X] star done\n');
    expect(description).toBe('Intro\nmore');
    expect(subtasks.map((s) => [s.text, s.completed])).toEqual([
      ['todo', false],
      ['done', true],
      ['star done', true],
    ]);
    expect(new Set(subtasks.map((s) => s.id)).size).toBe(3);
  });

  it('buildTaskBody(parseTaskBody(body)) is stable for canonical bodies', () => {
    const body = 'Top line\nSecond line\n- [ ] first\n- [x] second';
    expect(buildTaskBody(parseTaskBody(body))).toBe(body);
  });

  it('buildTaskBody prefers description over note and appends subtasks', () => {
    expect(buildTaskBody({ description: 'desc', note: 'note', subtasks: [{ id: '1', text: 'step', completed: false }] })).toBe(
      'desc\n- [ ] step',
    );
    expect(buildTaskBody({ note: 'only note' })).toBe('only note');
    expect(buildTaskBody({})).toBe('');
  });

  it('taskToAppTask maps every field the UI uses', () => {
    const t = taskToAppTask(taskEntity({ status: 'done', completed_at: '2026-12-20T09:00:00.000Z' }));
    expect(t).toMatchObject({
      id: 't_11112222',
      title: 'Ship vault',
      completed: true,
      status: 'done',
      priority: 'high',
      dueDate: '2026-12-30',
      tag: 'vault',
      position: 2,
      description: 'Top line\n\nSecond line',
      syncMode: 'local-only',
    });
    expect(t.subtasks?.map((s) => [s.text, s.completed])).toEqual([
      ['first step', false],
      ['second step', true],
    ]);
    expect(t.lastModified).toBe(Date.parse('2026-12-19T11:00:00.000Z'));
    expect(t.createdAt).toBe(Date.parse('2026-12-19T10:00:00.000Z'));
    expect(t.completedAt).toBe(Date.parse('2026-12-20T09:00:00.000Z'));
  });

  it('taskToAppTask leaves optional fields undefined when the file has none', () => {
    const t = taskToAppTask(taskEntity({ status: 'todo', priority: null, due: null, tag: null, position: null, body: '' }));
    expect(t.completed).toBe(false);
    expect(t.priority).toBeNull();
    expect(t.dueDate).toBeUndefined();
    expect(t.tag).toBeUndefined();
    expect(t.description).toBeUndefined();
    expect(t.subtasks).toBeUndefined();
    expect(t.completedAt).toBeUndefined();
  });

  it('appTaskToCreateInput maps AppTask → API input', () => {
    const task: AppTask = {
      id: 't_99990000',
      title: 'New task',
      completed: false,
      lastModified: 0,
      dueDate: '2026-12-31',
      priority: 'low',
      tag: 'ui',
      status: 'todo',
      description: 'desc',
      subtasks: [{ id: 's', text: 'sub', completed: true }],
      syncMode: 'local-only',
    };
    expect(appTaskToCreateInput(task, task.id)).toEqual({
      id: 't_99990000',
      title: 'New task',
      status: 'todo',
      priority: 'low',
      due: '2026-12-31',
      end_date: null,
      tag: 'ui',
      body: 'desc\n- [x] sub',
    });
    const noTitle = appTaskToCreateInput({ ...task, title: '  ' }, task.id);
    expect(noTitle.title).toBe('Untitled task');
    const done = appTaskToCreateInput({ ...task, completed: true, status: undefined }, task.id);
    expect(done.status).toBe('done');
  });

  it('appTaskDiff reports only changed fields', () => {
    const base = taskToAppTask(taskEntity());
    expect(appTaskDiff({ ...base }, base)).toEqual({});
    expect(appTaskDiff({ ...base, title: 'Renamed' }, base)).toEqual({ title: 'Renamed' });
    expect(appTaskDiff({ ...base, completed: true, status: 'done' }, base)).toEqual({ done: true });
    expect(appTaskDiff({ ...base, status: 'todo' }, base)).toEqual({ status: 'todo' });
    expect(appTaskDiff({ ...base, priority: null }, base)).toEqual({ priority: null });
    expect(appTaskDiff({ ...base, dueDate: undefined }, base)).toEqual({ due: null });
    expect(appTaskDiff({ ...base, endDate: '2027-01-02' }, base)).toEqual({ end_date: '2027-01-02' });
    expect(appTaskDiff({ ...base, tag: 'other' }, base)).toEqual({ tag: 'other' });
    expect(
      appTaskDiff({ ...base, subtasks: [{ id: 'x', text: 'new step', completed: false }] }, base),
    ).toEqual({ body: 'Top line\n\nSecond line\n- [ ] new step' });
    expect(
      appTaskDiff(
        { ...base, title: 'Both', priority: 'low', description: 'changed' },
        base,
      ),
    ).toEqual({ title: 'Both', priority: 'low', body: 'changed\n- [ ] first step\n- [x] second step' });
  });
});

describe('editor block → entity content', () => {
  it('blocks stay EditorBlock[] with inline HTML content intact', () => {
    const blocks: EditorBlock[] = [
      { id: 'b1', type: 'text', style: 'body', content: 'Hello <strong>world</strong>' },
      { id: 'b2', type: 'checklist', content: 'todo', checked: false },
    ];
    const e: Entity = {
      id: 'n_1',
      title: 'T',
      type: 'note',
      parentId: null,
      lastModified: 0,
      content: blocks,
      pairedEntityId: null,
      syncMode: 'local-only',
    };
    expect(e.content).toHaveLength(2);
    expect(e.content![0].content).toBe('Hello <strong>world</strong>');
    expect(e.content![1]).toMatchObject({ type: 'checklist', checked: false });
  });
});
