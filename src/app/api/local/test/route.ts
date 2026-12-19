import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import { readEnv } from '@/lib/vault/env';
import { runProviderTest, TEST_TARGETS, type TestTarget } from '@/lib/local/testProvider';

export const dynamic = 'force-dynamic';

/** POST /api/local/test { target } — one cheap real call with the saved key/url. */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<{ target?: string }>(req);
    if (!body.target || !TEST_TARGETS.includes(body.target as TestTarget)) {
      return fail(400, `unknown target: ${body.target ?? ''}`);
    }
    const config = await svc.repo.getConfig();
    const result = await runProviderTest(body.target as TestTarget, {
      env: readEnv(svc.vaultDir),
      ollamaUrl: config.local.ollama_url,
      lmstudioUrl: config.local.lmstudio_url,
      searxngUrl: config.web.searxng_url,
    });
    return ok(result);
  } catch (err) {
    return fromError(err);
  }
}
