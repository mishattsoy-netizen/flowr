import * as fs from 'node:fs'
import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault, readJson } from '@/lib/vault/http'
import { startBackgroundJob } from '@/lib/agent/jobs'
import { parseLocalUrl, pickJobForPort, readRememberedServers, rememberServer } from '@/lib/servers/status'

export const dynamic = 'force-dynamic'

/**
 * POST /api/servers/start — start the local server on a port again: { url?, port }.
 * Re-runs the last known command for that port (from the agent's background jobs / remembered
 * server state). Ports we have never seen a command for are refused with a hint.
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<{ url?: unknown; port?: unknown }>(req)
    const fromUrl = typeof body.url === 'string' ? parseLocalUrl(body.url) : null
    const port = typeof body.port === 'number' ? body.port : fromUrl?.port
    if (!port || !Number.isFinite(port)) return fail(400, 'port (or a local url) is required.')

    const { running, last } = pickJobForPort(svc.vaultDir, port)
    if (running) return ok({ already: true, port, job: { id: running.id, command: running.command, pid: running.pid, startedAt: running.startedAt } })

    const remembered = readRememberedServers(svc.vaultDir)[String(port)] ?? null
    const command = remembered?.command ?? last?.command ?? ''
    const workdir = remembered?.workdir ?? last?.workdir ?? ''
    if (!command || !workdir) {
      return fail(404, `No command is remembered for port ${port} — ask the agent to start the server once, then this button works.`)
    }
    if (!fs.existsSync(workdir)) return fail(400, `The folder for the remembered command no longer exists: ${workdir}`)
    const started = startBackgroundJob(svc.vaultDir, { command, cwd: workdir })
    if (!started.ok) return fail(500, `Could not start the server: ${started.error}`)
    rememberServer(svc.vaultDir, port, { command, workdir })
    return ok({ already: false, port, job: { id: started.job.id, command, pid: started.job.pid, startedAt: started.job.startedAt } })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, message)
  }
}
