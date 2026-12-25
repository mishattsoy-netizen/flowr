import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault } from '@/lib/vault/http'
import { listJobs, stopJob } from '@/lib/agent/jobs'
import { jobLogTail } from '@/lib/servers/status'

export const dynamic = 'force-dynamic'

/**
 * Agent background jobs for the Code-mode dock (5m.8b).
 * GET  → every job of this vault (running first) with its command, status, exit code and log tail.
 * POST { id, action: 'stop' } → stop a running job (kills its process tree via stopJob).
 */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const jobs = listJobs(svc.vaultDir).map((j) => ({
      id: j.id,
      pid: j.pid,
      command: j.command,
      workdir: j.workdir,
      ...(j.chatId ? { chatId: j.chatId } : {}),
      status: j.status,
      exitCode: j.exitCode,
      startedAt: j.startedAt,
      ...(j.endedAt ? { endedAt: j.endedAt } : {}),
      tail: jobLogTail(svc.vaultDir, j, 60),
    }))
    return ok({ jobs })
  } catch {
    return ok({ jobs: [] })
  }
}

export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  let body: { id?: unknown; action?: unknown }
  try {
    body = (await req.json()) as { id?: unknown; action?: unknown }
  } catch {
    return fail(400, 'invalid JSON body')
  }
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (!id) return fail(400, 'id is required.')
  if (body.action !== 'stop') return fail(400, 'action must be "stop".')
  const res = stopJob(svc.vaultDir, id)
  return ok({ stopped: res.ok, ...(res.error ? { error: res.error } : {}), id })
}
