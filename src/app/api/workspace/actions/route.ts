import { spawn } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fail, ok, readJson } from '@/lib/vault/http'

export const dynamic = 'force-dynamic'

function launch(command: string, args: string[]): void {
  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    })
    child.on('error', () => {
      /* best effort — OS handler/terminal may not be installed */
    })
    child.unref()
  } catch {
    /* best effort */
  }
}

function openFolder(dir: string): void {
  if (process.platform === 'win32') launch('explorer.exe', [dir])
  else if (process.platform === 'darwin') launch('open', [dir])
  else launch('xdg-open', [dir])
}

function openTerminal(dir: string): void {
  if (process.platform === 'win32') {
    // `start ""` opens a new window; `/K` keeps it open after cd.
    launch('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/K', `cd /d "${dir}"`])
  } else if (process.platform === 'darwin') {
    launch('open', ['-a', 'Terminal', dir])
  } else {
    launch(process.env.TERMINAL || 'x-terminal-emulator', ['--working-directory', dir])
  }
}

/**
 * POST /api/workspace/actions — open the Code project folder or a terminal at that folder.
 * `{ root, action: 'open-folder' | 'open-terminal' }`
 */
export async function POST(req: Request): Promise<Response> {
  try {
    const body = await readJson<{ root?: unknown; action?: unknown }>(req).catch(() => ({}) as { root?: unknown; action?: unknown })
    const root = typeof body.root === 'string' ? body.root.trim() : ''
    const action = body.action === 'open-folder' || body.action === 'open-terminal' ? body.action : null
    if (!action) return fail(400, 'unknown action')
    if (!root || !path.isAbsolute(root)) return fail(400, 'root must be an absolute path')

    let real: string
    try {
      real = fs.realpathSync(root)
      if (!fs.statSync(real).isDirectory()) return fail(400, 'root is not a directory')
    } catch {
      return fail(404, 'folder not found')
    }

    if (action === 'open-folder') openFolder(real)
    else openTerminal(real)
    return ok({ opened: action, path: real })
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : String(err))
  }
}
