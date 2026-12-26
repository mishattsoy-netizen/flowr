import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { parseMd } from './frontmatter';
import { BrainNodeFrontmatter, FlowrConfig, NoteFrontmatter, TaskFrontmatter } from './schemas';
import { parseCanvas } from './canvasFormat';
import { blocksToPlainText, markdownToBlocks } from './noteFormat';

/**
 * Disposable SQLite + FTS5 index over the vault files.
 *
 * The folder is the truth: this DB lives in `<vault>/.flowr/index.sqlite`,
 * can be deleted at any time and is rebuilt from disk (rebuildFromVault).
 */

export const SCHEMA_VERSION = '1';

export type DocKind = 'note' | 'canvas' | 'page' | 'task' | 'brain' | 'chat' | 'skill' | 'plugin' | 'config';

export interface DocInput {
  id: string;
  path: string;
  kind: DocKind;
  title: string;
  body: string;
  tags: string[];
  updated: number;
  size?: number;
  mtime?: number;
  broken?: boolean;
}

export interface DocSummary {
  id: string;
  path: string;
  kind: DocKind;
  title: string;
  tags: string[];
  updated: number;
  size: number;
  mtime: number;
  broken: boolean;
}

export interface SearchHit {
  id: string;
  path: string;
  kind: DocKind;
  title: string;
  snippet: string;
}

export interface VaultIndex {
  upsertDoc(doc: DocInput): void;
  removeDoc(id: string): void;
  search(q: string, limit?: number): SearchHit[];
  listDocs(kind?: DocKind): DocSummary[];
  listTreePaths(): Array<{ path: string; parent: string | null }>;
  findByPath(relPath: string): { id: string; kind: DocKind; broken: boolean } | null;
  rebuildFromVault(): { indexed: number; broken: number };
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
  close(): void;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS docs (
  id TEXT PRIMARY KEY,
  path TEXT UNIQUE NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  updated INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  mtime INTEGER NOT NULL DEFAULT 0,
  broken INTEGER NOT NULL DEFAULT 0
);
CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(title, body, tags, content='docs', content_rowid='rowid');
CREATE TRIGGER IF NOT EXISTS docs_ai AFTER INSERT ON docs BEGIN
  INSERT INTO docs_fts(rowid, title, body, tags) VALUES (new.rowid, new.title, new.body, new.tags);
END;
CREATE TRIGGER IF NOT EXISTS docs_ad AFTER DELETE ON docs BEGIN
  INSERT INTO docs_fts(docs_fts, rowid, title, body, tags) VALUES ('delete', old.rowid, old.title, old.body, old.tags);
END;
CREATE TRIGGER IF NOT EXISTS docs_au AFTER UPDATE ON docs BEGIN
  INSERT INTO docs_fts(docs_fts, rowid, title, body, tags) VALUES ('delete', old.rowid, old.title, old.body, old.tags);
  INSERT INTO docs_fts(rowid, title, body, tags) VALUES (new.rowid, new.title, new.body, new.tags);
END;
CREATE TABLE IF NOT EXISTS entities_tree (path TEXT PRIMARY KEY, parent TEXT);
`;

// ───────────────────────────── file → doc ─────────────────────────────

const LooseFrontmatter = z.object({}).passthrough();

type Loose = Record<string, unknown>;

function frontmatterOf(raw: string): { data: Loose; body: string } | null {
  if (!raw.startsWith('---')) return null;
  const parsed = parseMd(raw, LooseFrontmatter);
  return { data: parsed.data as Loose, body: parsed.body };
}

export function kindForPath(rel: string): DocKind | null {
  if (rel === 'flowr.yaml') return 'config';
  if (rel.startsWith('notes/')) {
    if (rel.endsWith('.page.html')) return 'page';
    if (rel.endsWith('.flowr.json')) return 'canvas';
    if (rel.endsWith('.md')) return 'note';
    return null;
  }
  if (rel.startsWith('tasks/') && rel.endsWith('.md')) return 'task';
  if (rel.startsWith('chats/') && rel.endsWith('.md')) return 'chat';
  if (rel.startsWith('brain/') && rel.endsWith('.md')) return 'brain';
  if (rel.startsWith('skills/') && rel.endsWith('/SKILL.md')) return 'skill';
  if (rel.startsWith('plugins/') && /(^|\/)plugin\.ya?ml$/.test(rel)) return 'plugin';
  return null;
}

export function docFromFile(rel: string, raw: string, mtime: number): DocInput | null {
  const kind = kindForPath(rel);
  if (!kind) return null;
  const base = { path: rel, kind, size: Buffer.byteLength(raw), mtime };
  const strTags = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string' && t.length > 0) : []);

  switch (kind) {
    case 'note': {
      const { data, body } = parseMd(raw, NoteFrontmatter, rel);
      return {
        ...base,
        id: data.id,
        title: data.title,
        tags: data.tags,
        updated: Date.parse(data.updated) || mtime,
        body: blocksToPlainText(markdownToBlocks(body)),
      };
    }
    case 'task': {
      const { data, body } = parseMd(raw, TaskFrontmatter, rel);
      return {
        ...base,
        id: data.id,
        title: data.title,
        tags: strTags((data as Loose).tags),
        updated: Date.parse(data.updated) || mtime,
        body,
      };
    }
    case 'brain': {
      const { data, body } = parseMd(raw, BrainNodeFrontmatter, rel);
      return {
        ...base,
        id: data.id,
        title: data.label,
        tags: data.tag_name ? [data.tag_name] : [],
        updated: Date.parse(data.updated) || mtime,
        body,
      };
    }
    case 'canvas': {
      const c = parseCanvas(raw, rel);
      const body = c.scene.pages
        .flatMap((page) => page.shapes)
        .map((el) => (el.type === 'text' && typeof el.content === 'string' ? el.content : ''))
        .filter(Boolean)
        .join('\n');
      return { ...base, id: c.id, title: c.title, tags: [], updated: mtime, body };
    }
    case 'page': {
      const meta = (name: string) => {
        const tags = raw.match(/<meta\b[^>]*>/gi) ?? []
        for (const tag of tags) {
          const n = tag.match(/\bname=["']([^"']+)["']/i)?.[1]
          if (n === name) return tag.match(/\bcontent=["']([^"']*)["']/i)?.[1] ?? ''
        }
        return ''
      }
      const title = meta('flowr-title') || raw.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim() || path.posix.basename(rel).replace(/\.page\.html$/, '')
      const id = meta('flowr-id') || `page:${rel}`
      const body = raw.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20000)
      return { ...base, id, title, tags: [], updated: mtime, body }
    }
    case 'chat': {
      const fm = frontmatterOf(raw);
      const id = typeof fm?.data.id === 'string' ? fm.data.id : `chat:${rel}`;
      const title = typeof fm?.data.title === 'string' ? fm.data.title : path.posix.basename(rel, '.md');
      return { ...base, id, title, tags: [], updated: mtime, body: fm?.body ?? raw };
    }
    case 'skill':
    case 'plugin': {
      let data: Loose = {};
      let body = raw;
      if (raw.startsWith('---')) {
        const fm = frontmatterOf(raw)!;
        data = fm.data;
        body = fm.body;
      } else if (/\.ya?ml$/.test(rel)) {
        data = (parseYaml(raw) ?? {}) as Loose;
        body = '';
      } else {
        const fm = frontmatterOf('---\n---\n' + raw) ?? { data: {}, body: raw };
        data = fm.data;
        body = fm.body;
      }
      const title = [data.name, data.title].find((v): v is string => typeof v === 'string') ?? path.posix.basename(path.posix.dirname(rel));
      return { ...base, id: `${kind}:${rel}`, title, tags: [], updated: mtime, body: [data.description, body].filter((v) => typeof v === 'string').join('\n') };
    }
    case 'config': {
      FlowrConfig.parse(parseYaml(raw) ?? {});
      return { ...base, id: 'config:flowr.yaml', title: 'flowr.yaml', tags: [], updated: mtime, body: raw };
    }
  }
}

export function brokenDocFor(rel: string, raw: string | null, mtime: number): DocInput {
  return {
    id: `broken:${rel}`,
    path: rel,
    kind: kindForPath(rel) ?? 'note',
    title: path.posix.basename(rel),
    body: '',
    tags: [],
    updated: mtime,
    size: raw ? Buffer.byteLength(raw) : 0,
    mtime,
    broken: true,
  };
}

// ───────────────────────────── snippets ─────────────────────────────

function makeSnippet(body: string, terms: string[]): string {
  const lower = body.toLowerCase();
  let idx = -1;
  for (const t of terms) {
    const i = lower.indexOf(t.toLowerCase());
    if (i !== -1 && (idx === -1 || i < idx)) idx = i;
  }
  if (idx === -1) return body.slice(0, 120);
  const start = Math.max(0, idx - 50);
  const end = Math.min(body.length, idx + 90);
  return `${start > 0 ? '…' : ''}${body.slice(start, end)}${end < body.length ? '…' : ''}`;
}

// ───────────────────────────── index ─────────────────────────────

export function openIndex(vaultDir: string): VaultIndex {
  const dbPath = path.join(vaultDir, '.flowr', 'index.sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
    db.exec(SCHEMA);
  } catch (err) {
    // Release the handle so a corrupt file can be quarantined/renamed (Windows locks open SQLite files).
    try { db.close(); } catch { /* ignore */ }
    throw err;
  }

  const getMetaStmt = db.prepare('SELECT value FROM meta WHERE key = ?');
  const setMetaStmt = db.prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const insertTree = db.prepare('INSERT OR IGNORE INTO entities_tree(path, parent) VALUES (?, ?)');
  const pruneFolders = db.prepare(
    `DELETE FROM entities_tree
     WHERE parent IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM entities_tree c WHERE c.parent = entities_tree.path)
       AND NOT EXISTS (SELECT 1 FROM docs d WHERE d.path = entities_tree.path)`,
  );

  function removeTreeEntries(rel: string) {
    db.prepare("DELETE FROM entities_tree WHERE path = ? OR path LIKE ? ESCAPE '\\'").run(rel, `${rel.replace(/[\\%_]/g, '\\$&')}/%`);
    let changed = true;
    while (changed) changed = pruneFolders.run().changes > 0;
  }

  function addTreeEntries(rel: string) {
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) {
      const folder = parts.slice(0, i).join('/');
      const parent = i === 1 ? null : parts.slice(0, i - 1).join('/');
      insertTree.run(folder, parent);
    }
    insertTree.run(rel, parts.length > 1 ? parts.slice(0, -1).join('/') : null);
  }

  function deleteDocRow(id: string) {
    db.prepare('DELETE FROM docs WHERE id = ?').run(id);
  }

  function upsertDoc(d: DocInput): void {
    const existing = db.prepare('SELECT path FROM docs WHERE id = ?').get(d.id) as { path: string } | undefined;
    if (existing && existing.path !== d.path) {
      deleteDocRow(d.id);
      removeTreeEntries(existing.path);
    }
    const clash = db.prepare('SELECT id FROM docs WHERE path = ? AND id <> ?').get(d.path, d.id) as { id: string } | undefined;
    if (clash) {
      deleteDocRow(clash.id);
      removeTreeEntries(d.path);
    }
    db.prepare(
      `INSERT INTO docs(id, path, kind, title, body, tags, updated, size, mtime, broken)
       VALUES (@id, @path, @kind, @title, @body, @tags, @updated, @size, @mtime, @broken)
       ON CONFLICT(id) DO UPDATE SET
         path = excluded.path, kind = excluded.kind, title = excluded.title, body = excluded.body,
         tags = excluded.tags, updated = excluded.updated, size = excluded.size,
         mtime = excluded.mtime, broken = excluded.broken`,
    ).run({
      id: d.id,
      path: d.path,
      kind: d.kind,
      title: d.title,
      body: d.body,
      tags: JSON.stringify(d.tags ?? []),
      updated: d.updated ?? 0,
      size: d.size ?? 0,
      mtime: d.mtime ?? 0,
      broken: d.broken ? 1 : 0,
    });
    addTreeEntries(d.path);
  }

  function removeDoc(id: string): void {
    const existing = db.prepare('SELECT path FROM docs WHERE id = ?').get(id) as { path: string } | undefined;
    if (!existing) return;
    deleteDocRow(id);
    removeTreeEntries(existing.path);
  }

  function likeSearch(terms: string[], limit: number): SearchHit[] {
    const clauses = terms.map(() => "(d.title LIKE ? ESCAPE '\\' OR d.body LIKE ? ESCAPE '\\' OR d.tags LIKE ? ESCAPE '\\')");
    const params: unknown[] = [];
    for (const t of terms) {
      const p = `%${t.replace(/[\\%_]/g, '\\$&')}%`;
      params.push(p, p, p);
    }
    const rows = db
      .prepare(
        `SELECT d.id, d.path, d.kind, d.title, d.body FROM docs d
         WHERE d.broken = 0 ${clauses.length ? `AND ${clauses.join(' AND ')}` : ''}
         ORDER BY d.title LIKE ? ESCAPE '\\' DESC, d.updated DESC LIMIT ?`,
      )
      .all(...params, `%${terms[0]?.replace(/[\\%_]/g, '\\$&') ?? ''}%`, limit) as Array<{ id: string; path: string; kind: DocKind; title: string; body: string }>;
    return rows.map((r) => ({ id: r.id, path: r.path, kind: r.kind, title: r.title, snippet: makeSnippet(r.body, terms) }));
  }

  function search(q: string, limit = 20): SearchHit[] {
    const terms = q
      .trim()
      .split(/\s+/)
      .map((t) => t.replace(/"/g, '').trim())
      .filter(Boolean);
    if (!terms.length) return [];

    if (terms.some((t) => t.length >= 2)) {
      const match = terms.map((t) => `"${t}"*`).join(' ');
      try {
        const rows = db
          .prepare(
            `SELECT d.id, d.path, d.kind, d.title, d.body FROM docs_fts f JOIN docs d ON d.rowid = f.rowid
             WHERE docs_fts MATCH ? AND d.broken = 0
             ORDER BY bm25(docs_fts, 10.0, 1.0, 3.0), d.updated DESC LIMIT ?`,
          )
          .all(match, limit) as Array<{ id: string; path: string; kind: DocKind; title: string; body: string }>;
        if (rows.length) {
          return rows.map((r) => ({ id: r.id, path: r.path, kind: r.kind, title: r.title, snippet: makeSnippet(r.body, terms) }));
        }
      } catch {
        // FTS syntax trouble — fall through to LIKE
      }
    }
    return likeSearch(terms, limit);
  }

  function listDocs(kind?: DocKind): DocSummary[] {
    const rows = (
      kind
        ? db.prepare('SELECT id, path, kind, title, tags, updated, size, mtime, broken FROM docs WHERE kind = ? ORDER BY path').all(kind)
        : db.prepare('SELECT id, path, kind, title, tags, updated, size, mtime, broken FROM docs ORDER BY path').all()
    ) as Array<Omit<DocSummary, 'tags' | 'broken'> & { tags: string; broken: number }>;
    return rows.map((r) => ({ ...r, tags: JSON.parse(r.tags) as string[], broken: r.broken === 1 }));
  }

  function listTreePaths() {
    return db.prepare('SELECT path, parent FROM entities_tree ORDER BY path').all() as Array<{ path: string; parent: string | null }>;
  }

  function walkFiles(dir: string, rel: string, out: string[]) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
      const childRel = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) walkFiles(path.join(dir, ent.name), childRel, out);
      else if (ent.isFile()) out.push(childRel);
    }
  }

  function rebuildFromVault(): { indexed: number; broken: number } {
    db.prepare('DELETE FROM docs').run();
    db.prepare('DELETE FROM entities_tree').run();
    const files: string[] = [];
    walkFiles(path.resolve(vaultDir), '', files);
    let indexed = 0;
    let broken = 0;
    for (const rel of files) {
      if (!kindForPath(rel)) continue;
      const abs = path.join(vaultDir, rel);
      let raw: string | null = null;
      try {
        const stat = fs.statSync(abs);
        raw = fs.readFileSync(abs, 'utf8');
        const doc = docFromFile(rel, raw, Math.round(stat.mtimeMs));
        if (doc) {
          upsertDoc(doc);
          indexed++;
        }
      } catch {
        upsertDoc(brokenDocFor(rel, raw, 0));
        broken++;
      }
    }
    return { indexed, broken };
  }

  function findByPath(relPath: string): { id: string; kind: DocKind; broken: boolean } | null {
    const row = db.prepare('SELECT id, kind, broken FROM docs WHERE path = ?').get(relPath) as
      | { id: string; kind: DocKind; broken: number }
      | undefined;
    return row ? { id: row.id, kind: row.kind, broken: row.broken === 1 } : null;
  }

  if (getMetaStmt.get('schema_version') === undefined) setMetaStmt.run('schema_version', SCHEMA_VERSION);

  return {
    upsertDoc,
    removeDoc,
    search,
    listDocs,
    listTreePaths,
    findByPath,
    rebuildFromVault,
    getMeta: (key) => {
      const row = getMetaStmt.get(key) as { value: string } | undefined;
      return row ? row.value : null;
    },
    setMeta: (key, value) => void setMetaStmt.run(key, value),
    close: () => db.close(),
  };
}
