import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Complete tool outputs written by the chat route (clipped transcript excerpts keep a `ref`). */
const DETAIL_DIR_REL = '.flowr/cache/tool-details/'
const MAX_DETAIL_BYTES = 2_000_000

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

/**
 * GET /api/ai/chat/tool-detail?ref=.flowr/cache/tool-details/<chatId>/<turnId>-<n>.txt
 * Returns `{ detail }` — the full output of one tool call (expanded step → "Full output").
 * Only accepts refs under the tool-details cache of the open vault.
 */
export async function GET(req: Request): Promise<Response> {
  const ref = (new URL(req.url).searchParams.get('ref') ?? '').replace(/\\/g, '/')
  if (!ref) return json({ error: 'ref is required.' }, 400)
  if (!ref.startsWith(DETAIL_DIR_REL) || ref.includes('..') || ref.includes('\0') || ref.includes('//')) {
    return json({ error: 'invalid ref.' }, 400)
  }
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 404)
    const root = path.resolve(svc.vaultDir, DETAIL_DIR_REL) + path.sep
    const abs = path.resolve(svc.vaultDir, ref)
    if (!abs.startsWith(root)) return json({ error: 'invalid ref.' }, 400)
    const stat = await fs.stat(abs)
    if (!stat.isFile() || stat.size > MAX_DETAIL_BYTES) return json({ error: 'not found.' }, 404)
    const detail = await fs.readFile(abs, 'utf8')
    return json({ detail })
  } catch {
    return json({ error: 'not found.' }, 404)
  }
}
