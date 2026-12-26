import { readUsage, resetUsage } from '@/lib/agent/usageStore'
import { fetchOpenRouterCredits } from '@/lib/agent/providerUsage'
import { readEnv } from '@/lib/vault/env'
import { getVault } from '@/lib/vault/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

/**
 * GET /api/vault/usage — durable token ledger from `.flowr/state/usage.jsonl` plus live provider
 * quota (OpenRouter credits). Keys stay server-side; only aggregates are returned.
 */
export async function GET(): Promise<Response> {
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    const records = readUsage(svc.vaultDir).slice(-20_000)
    const env = readEnv(svc.vaultDir)
    const openrouter = await fetchOpenRouterCredits(env.OPENROUTER_API_KEY?.trim() || undefined)
    return json({ records, quotas: { openrouter } })
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
}

/** POST /api/vault/usage { action: 'reset' } — move the local usage ledger to a backup and start fresh. */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    let action = ''
    try {
      const body = (await req.json()) as { action?: unknown }
      action = typeof body?.action === 'string' ? body.action : ''
    } catch {
      /* empty body */
    }
    if (action !== 'reset') return json({ error: 'Unknown action.' }, 400)
    const res = resetUsage(svc.vaultDir)
    return json({ ok: true, cleared: res.cleared, backup: res.backup, records: [] })
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
}
