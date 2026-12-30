import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok, readJson } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    return ok({ chats: await svc.repo.listChats() });
  } catch (err) {
    return fromError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const body = await readJson<{ title?: string; model?: string; provider?: string; modelId?: string; sessionMode?: 'chat' | 'code'; projectRoot?: string; projectName?: string }>(req).catch(() => ({}));
    return ok(await svc.repo.createChat(body), 201);
  } catch (err) {
    return fromError(err);
  }
}
