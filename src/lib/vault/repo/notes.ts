import { promises as fs, readdirSync } from 'node:fs';
import { parseMd, serializeMd } from '../frontmatter';
import { NoteFrontmatter, newId } from '../schemas';
import { legacyPageId, parseCanvas, serializeCanvas, type CanvasFile, type CanvasUpdatePatch } from '../canvasFormat';
import { blocksToMarkdown, markdownToBlocks } from '../noteFormat';
import { docFromFile } from '../index';
import { trashVaultPath } from '../trash';
import { absPath, fileExists, normalizeParent, nowIso, readText, relBasename, relDirname, uniquePath, type RepoContext } from './util';
import type { CanvasEntity, CreateNoteInput, NoteEntity, TreeEntry, UpdateNotePatch } from './types';

function indexDoc(ctx: RepoContext, rel: string, raw: string): void {
  try {
    const doc = docFromFile(rel, raw, Date.now());
    if (doc) ctx.index.upsertDoc(doc);
  } catch {
    // the file is written; the watcher/rebuild will surface it as broken
  }
}

/** API Markdown body is normalized CRLF/trailing-newline-free; the file itself is untouched. */
function cleanBody(body: string): string {
  return body.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

async function findDoc(ctx: RepoContext, id: string, kinds: Array<'note' | 'canvas' | 'page'>): Promise<{ path: string; kind: 'note' | 'canvas' | 'page' } | null> {
  const hit = ctx.index
    .listDocs()
    .find((d) => d.id === id && !d.broken && (kinds as string[]).includes(d.kind));
  return hit ? { path: hit.path, kind: hit.kind as 'note' | 'canvas' | 'page' } : null;
}

export function notesOps(ctx: RepoContext) {
  async function readNote(pathAbsRel: string): Promise<NoteEntity> {
    const raw = await readText(ctx, pathAbsRel);
    if (raw === null) throw new Error(`note not found: ${pathAbsRel}`);
    const { data, body } = parseMd(raw, NoteFrontmatter, pathAbsRel);
    const markdown = cleanBody(body);
    return {
      id: data.id,
      title: data.title,
      path: pathAbsRel,
      icon: data.icon,
      tags: data.tags,
      created: data.created,
      updated: data.updated,
      blocks: markdownToBlocks(markdown),
      markdown,
    };
  }

  async function readCanvas(pathAbsRel: string): Promise<CanvasEntity> {
    const raw = await readText(ctx, pathAbsRel);
    if (raw === null) throw new Error(`canvas not found: ${pathAbsRel}`);
    const c = parseCanvas(raw, pathAbsRel);
    return { id: c.id, title: c.title, path: pathAbsRel, background: c.background, scene: c.scene };
  }

  async function getEntity(id: string): Promise<NoteEntity | CanvasEntity | null> {
    const doc = await findDoc(ctx, id, ['note', 'canvas', 'page']);
    if (!doc) return null;
    try {
      return doc.kind === 'note' ? await readNote(doc.path) : await readCanvas(doc.path);
    } catch {
      return null;
    }
  }

  async function createNote(input: CreateNoteInput): Promise<NoteEntity> {
    const parent = normalizeParent(input.parentPath, 'notes');
    const rel = await uniquePath(ctx, parent, input.title, '.md');
    const now = nowIso();
    const fm = NoteFrontmatter.parse({
      id: input.id ?? newId('n'),
      title: input.title,
      ...(input.icon ? { icon: input.icon } : {}),
      tags: input.tags ?? [],
      created: now,
      updated: now,
    });
    const blocks = input.blocks ?? [];
    const body = input.markdown !== undefined ? cleanBody(input.markdown) : blocksToMarkdown(blocks);
    const raw = serializeMd(fm, body);
    await ctx.writer.write(rel, raw);
    indexDoc(ctx, rel, raw);
    return {
      id: fm.id,
      title: fm.title,
      path: rel,
      icon: fm.icon,
      tags: fm.tags,
      created: now,
      updated: now,
      blocks: input.markdown !== undefined ? markdownToBlocks(body) : blocks,
      markdown: body,
    };
  }

  async function createCanvas(input: { id?: string; title: string; parentPath?: string }): Promise<CanvasEntity> {
    const parent = normalizeParent(input.parentPath, 'notes');
    const rel = await uniquePath(ctx, parent, input.title, '.flowr.json');
    const id = input.id ?? newId('c');
    const pageId = legacyPageId(id);
    const file: CanvasFile = {
      formatVersion: 3,
      id,
      title: input.title,
      background: {},
      scene: {
        pages: [{ id: pageId, name: 'Page 1', shapes: [], bindings: [] }],
        activePageId: pageId,
        camera: { x: 0, y: 0, scale: 1 },
      },
    };
    const raw = serializeCanvas(file);
    await ctx.writer.write(rel, raw);
    indexDoc(ctx, rel, raw);
    return { id: file.id, title: file.title, path: rel, background: file.background, scene: file.scene };
  }

  async function updateNote(id: string, patch: UpdateNotePatch): Promise<NoteEntity> {
    const doc = await findDoc(ctx, id, ['note']);
    if (!doc) throw new Error(`note not found: ${id}`);
    const raw = (await readText(ctx, doc.path))!;
    const { data, body } = parseMd(raw, NoteFrontmatter, doc.path);
    const now = nowIso();
    const next = { ...data, ...(patch.title !== undefined ? { title: patch.title } : {}), ...(patch.tags !== undefined ? { tags: patch.tags } : {}), updated: now };
    if (patch.icon !== undefined) next.icon = patch.icon;
    // Prefer raw Markdown from the solid-page editor; keep the existing body
    // untouched when only metadata (title/tags/icon) changed so opening a note
    // never normalizes/rewrites its Markdown implicitly.
    const bodyText =
      patch.markdown !== undefined
        ? cleanBody(patch.markdown)
        : patch.blocks !== undefined
          ? blocksToMarkdown(patch.blocks)
          : cleanBody(body);
    const blocks = patch.blocks ?? markdownToBlocks(bodyText);
    const content = serializeMd(next, bodyText);

    let target = doc.path;
    if (patch.title !== undefined && patch.title !== data.title) {
      target = await uniquePath(ctx, relDirname(doc.path), patch.title, '.md', doc.path);
    }
    if (target !== doc.path) {
      await ctx.writer.write(target, content);
      await ctx.writer.remove(doc.path);
      ctx.index.removeDoc(id);
      indexDoc(ctx, target, content);
    } else {
      await ctx.writer.write(doc.path, content);
      indexDoc(ctx, doc.path, content);
    }
    return { id, title: next.title, path: target, icon: next.icon, tags: next.tags, created: next.created, updated: now, blocks, markdown: bodyText };
  }

  async function updateCanvas(id: string, patch: CanvasUpdatePatch): Promise<CanvasEntity> {
    const doc = await findDoc(ctx, id, ['canvas']);
    if (!doc) throw new Error(`canvas not found: ${id}`);
    const c = parseCanvas((await readText(ctx, doc.path))!, doc.path);
    const next: CanvasFile = {
      ...c,
      title: patch.title ?? c.title,
      background: patch.background ? { ...c.background, ...patch.background } : c.background,
      scene: {
        pages: patch.pages ?? c.scene.pages,
        activePageId: patch.activePageId ?? c.scene.activePageId,
        camera: patch.camera ?? c.scene.camera,
      },
    };
    const content = serializeCanvas(next);
    let target = doc.path;
    if (patch.title !== undefined && patch.title !== c.title) {
      target = await uniquePath(ctx, relDirname(doc.path), patch.title, '.flowr.json', doc.path);
    }
    await ctx.writer.write(target, content);
    if (target !== doc.path) {
      await ctx.writer.remove(doc.path);
      ctx.index.removeDoc(id);
    }
    indexDoc(ctx, target, content);
    return { id, title: next.title, path: target, background: next.background, scene: next.scene };
  }

  async function moveEntity(id: string, parentPath: string): Promise<string> {
    const doc = await findDoc(ctx, id, ['note', 'canvas', 'page']);
    if (!doc) throw new Error(`entity not found: ${id}`);
    const parent = parentPath.replace(/\\/g, '/').replace(/\/+$/, '');
    const target = `${parent}/${relBasename(doc.path)}`;
    if (target === doc.path) return target;
    if (await fileExists(ctx, target)) throw new Error(`target already exists: ${target}`);
    const raw = (await readText(ctx, doc.path))!;
    await ctx.writer.write(target, raw);
    await ctx.writer.remove(doc.path);
    ctx.index.removeDoc(id);
    indexDoc(ctx, target, raw);
    return target;
  }

  async function renameEntity(id: string, newTitle: string): Promise<string> {
    const doc = await findDoc(ctx, id, ['note', 'canvas', 'page']);
    if (!doc) throw new Error(`entity not found: ${id}`);
    if (doc.kind === 'note') return (await updateNote(id, { title: newTitle })).path;
    if (doc.kind === 'page') {
      // Pages keep their title in <meta name="flowr-title"> + <title>; rename file to match.
      const raw = (await readText(ctx, doc.path))!
      const esc = newTitle.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
      let next = raw
        .replace(/(<meta\s+name="flowr-title"\s+content=")[^"]*(")/i, `$1${esc}$2`)
        .replace(/<title>[^<]*<\/title>/i, `<title>${esc}</title>`)
      if (!/name="flowr-title"/i.test(next)) next = next.replace(/(<meta\s+name="flowr-id"[^>]*>)/i, `$1
<meta name="flowr-title" content="${esc}">`)
      const target = await uniquePath(ctx, relDirname(doc.path), newTitle, '.page.html', doc.path)
      await ctx.writer.write(target, next)
      if (target !== doc.path) {
        await ctx.writer.remove(doc.path)
        ctx.index.removeDoc(id)
      }
      indexDoc(ctx, target, next)
      return target
    }
    return (await updateCanvas(id, { title: newTitle })).path;
  }

  async function deleteEntity(idOrPath: string): Promise<void> {
    const doc = await findDoc(ctx, idOrPath, ['note', 'canvas', 'page']);
    if (doc) {
      await ctx.writer.trash(doc.path);
      ctx.index.removeDoc(idOrPath);
      return;
    }
    if (idOrPath.startsWith('notes/')) {
      const folder = idOrPath.replace(/\/+$/, '');
      for (const d of ctx.index.listDocs()) {
        if (d.path === folder || d.path.startsWith(`${folder}/`)) ctx.index.removeDoc(d.id);
      }
      await trashVaultPath(ctx.vaultDir, folder);
      return;
    }
    throw new Error(`entity not found: ${idOrPath}`);
  }

  /** Notes/ walk on disk: folders are real directories, empty groups/workspaces included. */
  function walkFolders(relDir: string, out: TreeEntry[]): void {
    let dirents: import('node:fs').Dirent[];
    try {
      dirents = readdirSync(absPath(ctx, relDir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of dirents.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!d.isDirectory() || d.name.startsWith('.')) continue;
      const rel = `${relDir}/${d.name}`;
      out.push({ path: rel, parent: relDir, kind: 'folder', id: null, title: d.name });
      walkFolders(rel, out);
    }
  }

  function listTree(): TreeEntry[] {
    const docs = ctx.index.listDocs().filter((d) => (d.kind === 'note' || d.kind === 'canvas' || d.kind === 'page') && !d.broken);
    const entries: TreeEntry[] = [];
    walkFolders('notes', entries);
    const folderPaths = new Set(entries.map((e) => e.path));
    for (const d of docs) {
      if (!d.path.startsWith('notes/') || folderPaths.has(d.path)) continue;
      entries.push({ path: d.path, parent: relDirname(d.path), kind: d.kind as 'note' | 'canvas' | 'page', id: d.id, title: d.title, updated: d.updated || d.mtime || undefined });
    }
    // Folders report the newest edited descendant so "recently edited" sorting is meaningful for them.
    const updatedByPath = new Map<string, number>();
    for (const e of entries) if (e.kind !== 'folder' && e.updated) updatedByPath.set(e.path, e.updated);
    for (const folder of entries) {
      if (folder.kind !== 'folder') continue;
      let newest = 0;
      const prefix = `${folder.path}/`;
      for (const [p, u] of updatedByPath) if (p.startsWith(prefix) && u > newest) newest = u;
      if (newest) folder.updated = newest;
    }
    // Tie-break identical timestamps by path so the order is stable, not arbitrary.
    return entries.sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0) || a.path.localeCompare(b.path));
  }

  function normalizeVaultFolder(input: string): string {
    const rel = input.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const segs = rel.split('/');
    if (segs.length < 2 || segs[0] !== 'notes' || segs.some((s) => s === '' || s === '.' || s === '..')) {
      throw new Error('invalid folder path');
    }
    return rel;
  }

  /** mkdir -p for a group/workspace folder (already exists → no-op). */
  async function createFolder(folderPath: string): Promise<string> {
    const rel = normalizeVaultFolder(folderPath);
    await fs.mkdir(absPath(ctx, rel), { recursive: true });
    return rel;
  }

  /** Rename/move a group folder on disk; the index is rebuilt so descendant paths stay right. */
  async function renameFolder(from: string, to: string): Promise<string> {
    const src = normalizeVaultFolder(from);
    const dst = normalizeVaultFolder(to);
    if (src === dst) return dst;
    if (dst.startsWith(`${src}/`)) throw new Error('invalid folder move');
    const srcAbs = absPath(ctx, src);
    const dstAbs = absPath(ctx, dst);
    const srcStat = await fs.stat(srcAbs).catch(() => null);
    if (!srcStat || !srcStat.isDirectory()) throw new Error(`folder not found: ${src}`);
    if (await fileExists(ctx, dst)) throw new Error(`target already exists: ${dst}`);
    await fs.mkdir(absPath(ctx, relDirname(dst)), { recursive: true });
    await fs.rename(srcAbs, dstAbs);
    ctx.index.rebuildFromVault();
    return dst;
  }

  return {
    getEntity,
    createNote,
    createCanvas,
    updateNote,
    updateCanvas,
    moveEntity,
    renameEntity,
    deleteEntity,
    listTree,
    createFolder,
    renameFolder,
  };
}

export type NotesOps = ReturnType<typeof notesOps>;
