import { getVault, listSkills } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import { installBundle, installSkill, removeSkill, setSkillEnabled } from '@/lib/skills/install';

export const dynamic = 'force-dynamic';

/** GET /api/vault/skills — installed skills with metadata (bundle, source, enabled, files). */
export async function GET(): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    return ok({ skills: listSkills(svc.vaultDir) });
  } catch (err) {
    return fromError(err);
  }
}

/**
 * POST /api/vault/skills — manage the vault's skills folder.
 * Body: { action: 'add' | 'add_bundle' | 'remove' | 'enable' | 'disable', name?, bundle? }
 * Answers with the action outcome plus the refreshed installed list.
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const body = await readJson<{ action?: unknown; name?: unknown; bundle?: unknown }>(req);
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const bundle = typeof body.bundle === 'string' ? body.bundle.trim() : '';
    let outcome;
    switch (action) {
      case 'add':
        if (!name) return fail(400, 'name is required');
        outcome = await installSkill(svc.repo, name);
        break;
      case 'add_bundle':
        if (!bundle) return fail(400, 'bundle is required');
        outcome = await installBundle(svc.repo, bundle);
        break;
      case 'remove':
        if (!name) return fail(400, 'name is required');
        outcome = await removeSkill(svc.repo, name);
        break;
      case 'enable':
      case 'disable':
        if (!name) return fail(400, 'name is required');
        outcome = await setSkillEnabled(svc.repo, name, action === 'enable');
        break;
      default:
        return fail(400, 'unknown action');
    }
    if (!outcome.ok) return fail(400, outcome.message ?? 'skill action failed');
    return ok({ ...outcome, skills: listSkills(svc.vaultDir) });
  } catch (err) {
    return fromError(err);
  }
}
