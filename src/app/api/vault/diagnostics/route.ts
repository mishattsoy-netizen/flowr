import { getVault } from '@/lib/vault/service'
import { buildDiagnostics } from '@/lib/diagnostics'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET /api/vault/diagnostics — redacted report for bug reports (Slice 5d.5). */
export async function GET(): Promise<Response> {
  try {
    const svc = await getVault()
    const report = await buildDiagnostics(svc)
    return new Response(JSON.stringify(report, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...(svc ? { 'Content-Disposition': 'attachment; filename="flowr-diagnostics.json"' } : {}),
      },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  }
}
