import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault } from '@/lib/vault/http'
import {
  findListeningPid,
  jobLogTail,
  parseLocalUrl,
  pickJobForPort,
  probeUrl,
  readRememberedServers,
  rememberServer,
} from '@/lib/servers/status'

export const dynamic = 'force-dynamic'

/**
 * GET /api/servers/info?url=… — live status of a local dev server for the browser-tab status dot:
 * probe result (real HTTP code + latency), the agent's background job serving that port (if any),
 * who else listens on the port, the last remembered command, and the job log tail.
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const raw = new URL(req.url).searchParams.get('url') ?? ''
    const target = parseLocalUrl(raw)
    if (!target) return fail(400, 'Not a local server URL.')
    const probe = await probeUrl(raw)
    const { running, last } = pickJobForPort(svc.vaultDir, target.port)
    const remembered = readRememberedServers(svc.vaultDir)[String(target.port)] ?? null
    const lastCommand = running?.command ?? remembered?.command ?? last?.command ?? null
    const lastWorkdir = running?.workdir ?? remembered?.workdir ?? last?.workdir ?? null
    if (running) rememberServer(svc.vaultDir, target.port, { command: running.command, workdir: running.workdir })
    else if (last && lastCommand && lastWorkdir) rememberServer(svc.vaultDir, target.port, { command: lastCommand, workdir: lastWorkdir })

    let listening = probe.reachable ? null : await findListeningPid(target.port)
    // A listener that IS the running job (server running but not answering yet) is not an extra "foreign" process.
    const pidIsJob = !!listening && !!running && listening.pid === running.pid
    if (pidIsJob) listening = null
    if (!listening && !running && probe.reachable) {
      const p = await findListeningPid(target.port)
      if (p) listening = p
    }

    return ok({
      origin: target.origin,
      host: target.host,
      port: target.port,
      reachable: probe.reachable,
      ...(probe.httpStatus !== undefined ? { httpStatus: probe.httpStatus } : {}),
      latencyMs: probe.latencyMs,
      ...(probe.error ? { error: probe.error } : {}),
      checkedAt: Date.now(),
      job: running
        ? {
            id: running.id,
            command: running.command,
            workdir: running.workdir,
            pid: running.pid,
            startedAt: running.startedAt,
            running: true,
            exitCode: running.exitCode,
          }
        : null,
      lastJob: last && !running ? { status: last.status, exitCode: last.exitCode, endedAt: last.endedAt ?? null } : null,
      lastCommand,
      lastWorkdir,
      canStart: !!lastCommand && !!lastWorkdir,
      pid: listening,
      logTail: running || last ? jobLogTail(svc.vaultDir, (running ?? last) as NonNullable<typeof last>) : '',
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, message)
  }
}
