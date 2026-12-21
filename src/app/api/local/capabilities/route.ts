import { getVault } from '@/lib/vault/service';
import { getModelCapabilities } from '@/lib/agent/modelCapabilities';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** GET /api/local/capabilities?provider=&model= — vision/video/limits for the selected model. */
export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const provider = (url.searchParams.get('provider') || '').trim();
  const model = (url.searchParams.get('model') || '').trim();
  if (!provider) return json({ error: 'provider is required.' }, 400);
  if (!model) {
    return json({ provider, model: '', vision: false, video: false, pdf: false, maxImageCount: 0, maxImageBytes: 0, unknown: true });
  }
  try {
    const svc = await getVault();
    const cfg = svc ? await svc.repo.getConfig() : undefined;
    const caps = await getModelCapabilities(provider, model, cfg);
    return json(caps);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
}
