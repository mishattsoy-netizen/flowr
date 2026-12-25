import { spawn } from 'node:child_process'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault, readJson } from '@/lib/vault/http'
import { resolveFileTarget } from '@/lib/files/access'

export const dynamic = 'force-dynamic'

function launch(command: string, args: string[]): void {
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', shell: process.platform === 'win32' })
    child.on('error', () => {
      /* the app may not be installed — best effort, the file stays viewable here */
    })
    child.unref()
  } catch {
    /* best effort */
  }
}

/**
 * POST /api/files/open — open a file outside Flowr: { path, app?: 'default' | 'vscode' | 'folder' }.
 * `folder` reveals the file in Explorer / Finder. Only files under the allowed roots can be opened.
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<{ path?: unknown; app?: unknown }>(req)
    const raw = typeof body.path === 'string' ? body.path : ''
    const app = body.app === 'vscode' ? 'vscode' : body.app === 'folder' ? 'folder' : 'default'
    const res = resolveFileTarget(svc.vaultDir, raw)
    if (!res.ok) return fail(res.error.includes('outside') ? 403 : 404, res.error)
    const abs = res.file.abs
    if (app === 'vscode') {
      launch('code', ['-g', abs])
      return ok({ opened: 'vscode', path: abs })
    }
    if (app === 'folder') {
      if (process.platform === 'win32') launch('explorer.exe', [`/select,${abs}`])
      else if (process.platform === 'darwin') launch('open', ['-R', abs])
      else launch('xdg-open', [path.dirname(abs)])
      return ok({ opened: 'folder', path: abs })
    }
    if (process.platform === 'win32') launch('cmd', ['/c', 'start', '', abs])
    else if (process.platform === 'darwin') launch('open', [abs])
    else launch('xdg-open', [abs])
    return ok({ opened: 'default', path: abs })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, message)
  }
}
