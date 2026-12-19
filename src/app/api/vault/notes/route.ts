import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok, readJson } from '@/lib/vault/http';
import type { CreateNoteInput } from '@/lib/vault/repo';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const body = await readJson<CreateNoteInput>(req);
    if (!body.title || !body.title.trim()) return Response.json({ error: 'title is required' }, { status: 400 });
    return ok(await svc.repo.createNote({ ...body, title: body.title.trim() }), 201);
  } catch (err) {
    return fromError(err);
  }
}
