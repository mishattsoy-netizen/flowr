import * as fs from 'node:fs'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault } from '@/lib/vault/http'
import { defaultRoots, isInsideRoot } from '@/lib/files/access'

export const dynamic = 'force-dynamic'

const SKIP_DIRS = new Set(['.git', '.flowr', 'node_modules', '.next'])
const MAX_MATCHES = 8

/**
 * GET /api/files/locate?path=… — helper for the "file not found" pane state: does the file's
 * folder still exist, and are there files with the same name elsewhere in the vault?
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const raw = (new URL(req.url).searchParams.get('path') ?? '').trim()
    if (!raw) return fail(400, 'path is required')
    const vaultDir = svc.vaultDir
    const abs = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(vaultDir, raw)
    const name = path.basename(abs)
    const dir = path.dirname(abs)
    const roots = defaultRoots(vaultDir)
    let dirExists = false
    try {
      if (fs.statSync(dir).isDirectory()) {
        let real = dir
        try {
          real = fs.realpathSync(dir)
        } catch {
          /* keep resolved path */
        }
        dirExists = isInsideRoot(roots, dir) || isInsideRoot(roots, real)
      }
    } catch {
      dirExists = false
    }
    const matches: string[] = []
    const walk = (d: string, depth: number) => {
      if (matches.length >= MAX_MATCHES || depth > 8) return
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(d, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of entries) {
        if (matches.length >= MAX_MATCHES) return
        if (SKIP_DIRS.has(e.name)) continue
        if (e.name.startsWith('.') && e.name.toLowerCase() !== name.toLowerCase()) continue
        const p = path.join(d, e.name)
        if (e.isDirectory()) {
          walk(p, depth + 1)
        } else if (e.name.toLowerCase() === name.toLowerCase()) {
          matches.push(path.relative(vaultDir, p).split(path.sep).join('/'))
        }
      }
    }
    walk(vaultDir, 0)
    return ok({ name, dirExists, matches })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, message)
  }
}
