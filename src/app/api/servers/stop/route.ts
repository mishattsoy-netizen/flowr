import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault, readJson } from '@/lib/vault/http'
import { stopJob } from '@/lib/agent/jobs'
import { killProcessTree } from '@/lib/agent/processRegistry'
import { findListeningPid, parseLocalUrl, pickJobForPort, rememberServer } from '@/lib/servers/status'

export const dynamic = 'force-dynamic'

/**
 * POST /api/servers/stop — stop the local server on a port: { url?, port, pid? }.
 * 1) a running agent background job serving that port → stopJob (kills its process tree);
 * 2) otherwise a foreign listener: only when the caller passes the exact pid it saw listening
 *    (re-verified here against the OS — never an arbitrary PID).
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<{ url?: unknown; port?: unknown; pid?: unknown }>(req)
    const fromUrl = typeof body.url === 'string' ? parseLocalUrl(body.url) : null
    const port = typeof body.port === 'number' ? body.port : fromUrl?.port
    if (!port || !Number.isFinite(port)) return fail(400, 'port (or a local url) is required.')

    const { running } = pickJobForPort(svc.vaultDir, port)
    if (running) {
      rememberServer(svc.vaultDir, port, { command: running.command, workdir: running.workdir })
      const res = stopJob(svc.vaultDir, running.id)
      if (!res.ok) return fail(409, `Could not stop the server job: ${res.error ?? 'unknown error'}.`)
      return ok({ stopped: 'job', port, jobId: running.id, command: running.command })
    }

    const wantedPid = typeof body.pid === 'number' ? body.pid : null
    if (!wantedPid) {
      return fail(404, `No background job is serving port ${port}. Start the server through the agent (or pass the exact pid of the listener).`)
    }
    const listening = await findListeningPid(port)
    if (!listening || listening.pid !== wantedPid) {
      return fail(409, `PID ${wantedPid} is not the process listening on port ${port} anymore.`)
    }
    const killed = killProcessTree(wantedPid)
    if (!killed) return fail(500, `Could not stop PID ${wantedPid}.`)
    return ok({ stopped: 'pid', port, pid: wantedPid })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, message)
  }
}
