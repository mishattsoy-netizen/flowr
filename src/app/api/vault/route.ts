import * as path from 'node:path';
import { getVault, initVaultAt, listPlugins, listSkills, resolveVaultDir, vaultExists } from '@/lib/vault/service';
import { fail, fromError, ok, readJson } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

async function bootstrap(): Promise<Response> {
  const dir = resolveVaultDir();
  const vault = { path: dir, name: path.basename(dir), exists: vaultExists(dir) };
  const svc = await getVault();
  if (!svc) {
    return ok({ vault, config: null, tree: [], tasks: [], brains: [], chats: [], skills: [], plugins: [] });
  }
  const [config, tasks, chats, brains] = await Promise.all([
    svc.repo.getConfig(),
    svc.repo.listTasks(),
    svc.repo.listChats(),
    svc.repo.listBrains(),
  ]);
  return ok({
    vault,
    config,
    tree: svc.repo.listTree(),
    tasks,
    brains,
    chats,
    skills: listSkills(svc.vaultDir),
    plugins: listPlugins(svc.vaultDir),
  });
}

export async function GET(): Promise<Response> {
  try {
    return await bootstrap();
  } catch (err) {
    return fromError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const body = await readJson<{ action?: string; path?: string }>(req);
    if (body.action !== 'init') return fail(400, 'unknown action');
    if (!body.path || !body.path.trim()) return fail(400, 'path is required');
    await initVaultAt(body.path.trim());
    return await bootstrap();
  } catch (err) {
    return fromError(err);
  }
}
