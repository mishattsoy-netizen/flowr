import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import type { CreateBrainNodeInput, UpdateBrainNodePatch } from '@/lib/vault/repo';

export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const brain = new URL(req.url).searchParams.get('brain') ?? 'main';
    return ok(await svc.repo.getBrainGraph(brain));
  } catch (err) {
    return fromError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const body = await readJson<Record<string, unknown>>(req);
    switch (body.action) {
      case 'add':
        return ok(
          await svc.repo.addBrainNode(String(body.brain ?? 'main'), body.node as CreateBrainNodeInput),
          201,
        );
      case 'update':
        return ok(await svc.repo.updateBrainNode(String(body.id), body.patch as UpdateBrainNodePatch));
      case 'remove':
        await svc.repo.removeBrainNode(String(body.id));
        return ok({ ok: true });
      case 'link':
        return ok(
          await svc.repo.linkNodes(String(body.from), String(body.to), {
            label: typeof body.label === 'string' ? body.label : undefined,
            from_side: body.from_side as 'top' | 'right' | 'bottom' | 'left' | undefined,
            to_side: body.to_side as 'top' | 'right' | 'bottom' | 'left' | undefined,
          }),
        );
      case 'unlink':
        return ok(await svc.repo.unlinkNodes(String(body.from), String(body.to)));
      case 'brains':
        return ok({ brains: await svc.repo.listBrains() });
      default:
        return fail(400, 'unknown action');
    }
  } catch (err) {
    return fromError(err);
  }
}
