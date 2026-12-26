import { createHash } from 'node:crypto'
import * as path from 'node:path'
import { stat as fsStat } from 'node:fs/promises'
import { docFromFile } from '../index'
import { newId } from '../schemas'
import { normalizeParent, nowIso, readText, uniquePath, type RepoContext } from './util'
import type { CreatePageInput, PageEntity, PageSummary, UpdatePagePatch } from './types'

/**
 * Interactive pages (Slice 5g.4): `.page.html` files under notes/, plain HTML/CSS/JS with a
 * small meta block carrying the vault id + title. They are indexed like notes so they show in
 * the tree/sidebar and can be deleted through delete_vault_items.
 */

const MAX_PAGE_BYTES = 512_000

function indexDoc(ctx: RepoContext, rel: string, raw: string): void {
  try {
    const doc = docFromFile(rel, raw, Date.now())
    if (doc) ctx.index.upsertDoc(doc)
  } catch {
    // written; the watcher/rebuild will flag it as broken
  }
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function versionOf(code: string): string {
  return createHash('sha1').update(code).digest('hex').slice(0, 12)
}

function readMeta(raw: string, name: string): string {
  const tags = raw.match(/<meta\b[^>]*>/gi) ?? []
  for (const tag of tags) {
    const n = tag.match(/\bname=["']([^"']+)["']/i)?.[1]
    if (n === name) return tag.match(/\bcontent=["']([^"']*)["']/i)?.[1] ?? ''
  }
  return ''
}

function titleOf(raw: string, fallback = 'Page'): string {
  return readMeta(raw, 'flowr-title') || raw.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim() || fallback
}

/** Wrap a fragment (or normalise a full document) into a stored page with the Flowr meta block. */
export function ensurePageDocument(code: string, meta: { id: string; title: string }): string {
  const title = escapeAttr(meta.title)
  const metas = `<meta name="flowr-id" content="${escapeAttr(meta.id)}">\n<meta name="flowr-title" content="${title}">\n<meta name="flowr-bridge" content="1">`
  let out = code.trim()
  if (/<html[\s>]/i.test(out)) {
    // Full document supplied: inject/replace our meta tags and keep the rest untouched.
    out = out.replace(/<meta\s+name=["']flowr-(?:id|title|bridge)["'][^>]*>\s*/gi, '')
    if (/<head[^>]*>/i.test(out)) out = out.replace(/<head[^>]*>/i, (m) => `${m}\n${metas}`)
    else out = out.replace(/<html[^>]*>/i, (m) => `${m}\n<head>\n<meta charset="utf-8">\n${metas}\n</head>`)
    if (!/<title>/i.test(out)) out = out.replace(/<\/head>/i, `<title>${title}</title>\n</head>`)
    return out
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${metas}
<title>${title}</title>
</head>
<body>
${out}
</body>
</html>
`
}

export function pagesOps(ctx: RepoContext) {
  async function listPages(): Promise<PageSummary[]> {
    const out: PageSummary[] = []
    for (const d of ctx.index.listDocs('page')) {
      if (d.broken) continue
      out.push({ id: d.id, title: d.title, path: d.path, updated: new Date(d.updated || d.mtime).toISOString() })
    }
    return out.sort((a, b) => a.title.localeCompare(b.title))
  }

  async function readPage(idOrPath: string): Promise<PageEntity> {
    const doc = ctx.index
      .listDocs('page')
      .find((d) => !d.broken && (d.id === idOrPath || d.path === idOrPath))
    if (!doc) throw new Error(`page not found: ${idOrPath}`)
    const raw = await readText(ctx, doc.path)
    if (raw === null) throw new Error(`page not found: ${idOrPath}`)
    const stat = await fsStat(path.join(ctx.vaultDir, doc.path)).catch(() => null)
    return {
      id: doc.id,
      title: titleOf(raw, doc.title),
      path: doc.path,
      code: raw,
      version: versionOf(raw),
      created: stat ? new Date(stat.birthtimeMs || stat.mtimeMs).toISOString() : nowIso(),
      updated: stat ? new Date(stat.mtimeMs).toISOString() : nowIso(),
    }
  }

  async function createPage(input: CreatePageInput): Promise<PageEntity> {
    const title = (input.title ?? '').trim()
    if (!title) throw new Error('title is required')
    const code = typeof input.code === 'string' ? input.code : ''
    if (!code.trim()) throw new Error('code is required')
    const id = input.id ?? newId('p')
    const withId = ensurePageDocument(code, { id, title })
    if (Buffer.byteLength(withId, 'utf8') > MAX_PAGE_BYTES) {
      throw new Error(`page is too large (limit ${Math.round(MAX_PAGE_BYTES / 1024)} KB)`)
    }
    const parent = normalizeParent(input.parentPath, 'notes')
    const rel = await uniquePath(ctx, parent, title, '.page.html')
    await ctx.writer.write(rel, withId)
    indexDoc(ctx, rel, withId)
    return readPage(id)
  }

  async function updatePage(id: string, patch: UpdatePagePatch): Promise<PageEntity> {
    const cur = await readPage(id)
    let nextCode = cur.code
    if (Array.isArray(patch.edits) && patch.edits.length) {
      if (patch.code !== undefined) throw new Error('pass either edits or code, not both')
      for (const edit of patch.edits) {
        const find = typeof edit?.find === 'string' ? edit.find : ''
        const replace = typeof edit?.replace === 'string' ? edit.replace : ''
        if (!find) throw new Error('each edit needs a non-empty find string')
        if (!nextCode.includes(find)) throw new Error(`edit find text not found: ${find.slice(0, 60)}`)
        nextCode = nextCode.replace(find, replace)
      }
    } else if (patch.code !== undefined) {
      if (!patch.baseVersion) throw new Error('baseVersion is required for a full code rewrite (call read_page first)')
      if (patch.baseVersion !== cur.version) {
        throw new Error(`page changed since it was read (version ${cur.version} ≠ ${patch.baseVersion}) — call read_page again`)
      }
      // Keep the Flowr meta block (id/title) on a full rewrite so the page stays indexed.
      nextCode = ensurePageDocument(patch.code, { id: cur.id, title: patch.title?.trim() || cur.title })
    }
    let nextTitle = cur.title
    if (patch.title !== undefined && patch.title.trim() && patch.title.trim() !== cur.title) {
      nextTitle = patch.title.trim()
      nextCode = nextCode
        .replace(/(<meta\s+name="flowr-title"\s+content=")[^"]*(")/i, `$1${escapeAttr(nextTitle)}$2`)
        .replace(/<title>[^<]*<\/title>/i, `<title>${escapeAttr(nextTitle)}</title>`)
    }
    if (Buffer.byteLength(nextCode, 'utf8') > MAX_PAGE_BYTES) {
      throw new Error(`page is too large (limit ${Math.round(MAX_PAGE_BYTES / 1024)} KB)`)
    }
    let target = cur.path
    if (nextTitle !== cur.title) {
      target = await uniquePath(ctx, cur.path.slice(0, cur.path.lastIndexOf('/')), nextTitle, '.page.html', cur.path)
    }
    await ctx.writer.write(target, nextCode)
    if (target !== cur.path) {
      await ctx.writer.remove(cur.path)
      ctx.index.removeDoc(id)
    }
    indexDoc(ctx, target, nextCode)
    return readPage(id)
  }

  return { listPages, readPage, createPage, updatePage }
}

export type PagesOps = ReturnType<typeof pagesOps>
