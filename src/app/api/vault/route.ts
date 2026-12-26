import * as path from 'node:path';
import { getVault, initVaultAt, inspectVaultPath, listPlugins, listSkills, resolveVaultDir, vaultExists } from '@/lib/vault/service';
import { fail, fromError, ok, readJson } from '@/lib/vault/http';

import { ensureRuntime } from '@/lib/connectors/runtime'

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
  // Start the connector runtime (Telegram channel + routines) whenever the app boots.
  try {
    ensureRuntime(svc.vaultDir)
  } catch {
    /* runtime must never break bootstrap */
  }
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
    const info = inspectVaultPath(body.path.trim());
    if (info.exists && !info.isDirectory) return fail(400, 'that path is a file, not a folder');
    if (info.exists && info.isDirectory && !info.isVault && !info.isEmpty) {
      return fail(400, 'that folder already has files in it — choose an empty folder or a new one');
    }
    await initVaultAt(body.path.trim());
    return await bootstrap();
  } catch (err) {
    return fromError(err);
  }
}
