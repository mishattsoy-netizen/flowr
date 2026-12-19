import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { slugify } from '../schemas';
import type { VaultIndex } from '../index';
import type { VaultWriter } from '../writer';

export interface RepoContext {
  vaultDir: string;
  writer: VaultWriter;
  index: VaultIndex;
}

export const nowIso = () => new Date().toISOString();

export const absPath = (ctx: RepoContext, rel: string) => path.join(ctx.vaultDir, rel);

export async function readText(ctx: RepoContext, rel: string): Promise<string | null> {
  try {
    return await fs.readFile(absPath(ctx, rel), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export async function fileExists(ctx: RepoContext, rel: string): Promise<boolean> {
  try {
    await fs.access(absPath(ctx, rel));
    return true;
  } catch {
    return false;
  }
}

/** Normalize a folder path like "notes/Flowr/" → "notes/Flowr"; "" → "notes". */
export function normalizeParent(parentPath: string | undefined, fallback: string): string {
  const cleaned = (parentPath ?? '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!cleaned) return fallback;
  return cleaned;
}

/** `<folder>/<slug><ext>`, suffixed `-2`, `-3`… if the file already exists. */
export async function uniquePath(ctx: RepoContext, folder: string, title: string, ext: string, ignoreRel?: string): Promise<string> {
  const slug = slugify(title);
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${slug}${ext}` : `${slug}-${n}${ext}`;
    const rel = `${folder}/${name}`;
    if (rel === ignoreRel) return rel;
    if (!(await fileExists(ctx, rel))) return rel;
  }
}

export function relDirname(rel: string): string {
  const i = rel.lastIndexOf('/');
  return i === -1 ? '' : rel.slice(0, i);
}

export function relBasename(rel: string): string {
  const i = rel.lastIndexOf('/');
  return i === -1 ? rel : rel.slice(i + 1);
}

/** Deep-merge plain objects (arrays and scalars replaced). */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch === undefined ? base : patch) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = k in out ? deepMerge(out[k], v) : v;
  }
  return out as T;
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** True if index knows a doc at this path (used to keep renames collision-free). */
export function indexHasPath(index: VaultIndex, rel: string): boolean {
  return index.findByPath(rel) !== null;
}
