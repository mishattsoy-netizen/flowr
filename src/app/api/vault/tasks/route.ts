import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok, readJson } from '@/lib/vault/http';
import type { CreateTaskInput } from '@/lib/vault/repo';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    return ok({ tasks: await svc.repo.listTasks() });
  } catch (err) {
    return fromError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const body = await readJson<CreateTaskInput>(req);
    if (!body.title || !body.title.trim()) return Response.json({ error: 'title is required' }, { status: 400 });
    return ok(await svc.repo.createTask({ ...body, title: body.title.trim() }), 201);
  } catch (err) {
    return fromError(err);
  }
}
