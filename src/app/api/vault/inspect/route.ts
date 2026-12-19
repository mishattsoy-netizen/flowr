import { inspectVaultPath } from '@/lib/vault/service';
import { fail, fromError, ok } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/** GET /api/vault/inspect?path=… — is this folder a usable vault location? (first-run wizard) */
export async function GET(req: Request): Promise<Response> {
  try {
    const raw = new URL(req.url).searchParams.get('path')?.trim();
    if (!raw) return fail(400, 'path is required');
    return ok(inspectVaultPath(raw));
  } catch (err) {
    return fromError(err);
  }
}
