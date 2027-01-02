import { getVault } from '@/lib/vault/service'
import { noVault, ok } from '@/lib/vault/http'
import { readShareConfig } from '@/lib/share/cloudflare'

export const dynamic = 'force-dynamic'

/** GET /api/share/status — whether Cloudflare Pages share links are configured. */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const { status } = readShareConfig(svc.vaultDir)
  return ok(status)
}
