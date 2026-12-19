import { parseMd, serializeMd } from '../frontmatter';
import { TaskFrontmatter, newId } from '../schemas';
import { docFromFile } from '../index';
import { nowIso, readText, uniquePath, type RepoContext } from './util';
import type { CreateTaskInput, TaskEntity, UpdateTaskPatch } from './types';

function indexTask(ctx: RepoContext, rel: string, raw: string): void {
  try {
    const doc = docFromFile(rel, raw, Date.now());
    if (doc) ctx.index.upsertDoc(doc);
  } catch {
    // written to disk; the watcher/index rebuild will flag it as broken
  }
}

export function tasksOps(ctx: RepoContext) {
  async function readTask(pathRel: string): Promise<TaskEntity> {
    const raw = await readText(ctx, pathRel);
    if (raw === null) throw new Error(`task not found: ${pathRel}`);
    const { data, body } = parseMd(raw, TaskFrontmatter, pathRel);
    return { ...data, path: pathRel, body };
  }

  async function findTaskPath(id: string): Promise<string | null> {
    return ctx.index.listDocs('task').find((d) => d.id === id && !d.broken)?.path ?? null;
  }

  async function listTasks(): Promise<TaskEntity[]> {
    const out: TaskEntity[] = [];
    for (const d of ctx.index.listDocs('task')) {
      if (d.broken) continue;
      try {
        out.push(await readTask(d.path));
      } catch {
        // skip unreadable task
      }
    }
    return out;
  }

  async function getTask(id: string): Promise<TaskEntity | null> {
    const path = await findTaskPath(id);
    return path ? readTask(path) : null;
  }

  async function createTask(input: CreateTaskInput): Promise<TaskEntity> {
    const rel = await uniquePath(ctx, 'tasks', input.title, '.md');
    const now = nowIso();
    const fm = TaskFrontmatter.parse({
      id: input.id ?? newId('t'),
      title: input.title,
      status: input.status ?? 'todo',
      priority: input.priority ?? null,
      due: input.due ?? null,
      end_date: input.end_date ?? null,
      workspace: input.workspace ?? null,
      tag: input.tag ?? null,
      ...(input.tags ? { tags: input.tags } : {}),
      created: now,
      updated: now,
    });
    const body = input.body ?? '';
    const raw = serializeMd(fm, body);
    await ctx.writer.write(rel, raw);
    indexTask(ctx, rel, raw);
    return { ...fm, path: rel, body };
  }

  async function updateTask(id: string, patch: UpdateTaskPatch): Promise<TaskEntity> {
    const path = await findTaskPath(id);
    if (!path) throw new Error(`task not found: ${id}`);
    const cur = await readTask(path);
    const now = nowIso();
    const next: TaskEntity = { ...cur, updated: now };
    if (patch.title !== undefined) next.title = patch.title;
    if (patch.priority !== undefined) next.priority = patch.priority;
    if (patch.due !== undefined) next.due = patch.due;
    if (patch.end_date !== undefined) next.end_date = patch.end_date;
    if (patch.workspace !== undefined) next.workspace = patch.workspace;
    if (patch.tag !== undefined) next.tag = patch.tag;
    if (patch.body !== undefined) next.body = patch.body;

    // status / done ⇄ completed_at
    if (patch.status !== undefined) next.status = patch.status;
    else if (patch.done !== undefined) next.status = patch.done ? 'done' : 'todo';
    if (next.status === 'done') next.completed_at = next.completed_at ?? now;
    else next.completed_at = null;
    if (patch.done === false) next.completed_at = null;

    let target = path;
    if (patch.title !== undefined && patch.title !== cur.title) {
      target = await uniquePath(ctx, 'tasks', patch.title, '.md', path);
    }
    const { path: _path, body, ...fm } = next;
    const raw = serializeMd(fm, body);
    await ctx.writer.write(target, raw);
    if (target !== path) {
      await ctx.writer.remove(path);
      ctx.index.removeDoc(id);
    }
    indexTask(ctx, target, raw);
    return { ...next, path: target };
  }

  async function deleteTask(id: string): Promise<void> {
    const path = await findTaskPath(id);
    if (!path) throw new Error(`task not found: ${id}`);
    await ctx.writer.remove(path);
    ctx.index.removeDoc(id);
  }

  return { listTasks, getTask, createTask, updateTask, deleteTask };
}

export type TasksOps = ReturnType<typeof tasksOps>;
