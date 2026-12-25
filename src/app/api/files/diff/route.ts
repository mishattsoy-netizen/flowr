import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault } from '@/lib/vault/http'
import { NON_TEXT_KINDS, classifyFile, displayPath, readTextFile, resolveFileTarget } from '@/lib/files/access'
import { readEditSnapshot } from '@/lib/files/editSnapshots'
import { diffStats } from '@/lib/files/lineDiff'

export const dynamic = 'force-dynamic'

const DIFF_MAX_CHARS = 300_000

/**
 * GET /api/files/diff?path=… — data for the pane's diff tab (Slice 5m.8c):
 * the file's content before the agent's last write/edit (pre-edit snapshot) vs its current content.
 * `before: null` when no snapshot was recorded yet.
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const raw = new URL(req.url).searchParams.get('path') ?? ''
    const res = resolveFileTarget(svc.vaultDir, raw)
    if (!res.ok) return fail(res.error.includes('outside') ? 403 : 404, res.error)
    const display = displayPath(res.file)
    // html/css/code/etc. are text files too — only binary kinds have no diff.
    if ((NON_TEXT_KINDS as readonly string[]).includes(classifyFile(res.file.abs))) {
      return fail(400, 'A diff is only available for text files.')
    }
    const read = readTextFile(res.file.abs, DIFF_MAX_CHARS)
    if (read.binary) return fail(400, 'Not a text file.')
    const after = read.text
    const snap = readEditSnapshot(svc.vaultDir, display)
    if (!snap) {
      return ok({ path: display, before: null, after, created: false, snapshotAt: null, truncated: read.truncated, stats: null })
    }
    const before = snap.before
    const stats = diffStats(before, after)
    return ok({
      path: display,
      before,
      after,
      created: snap.created,
      snapshotAt: snap.at,
      truncated: read.truncated || before.length > DIFF_MAX_CHARS,
      stats,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, message)
  }
}
