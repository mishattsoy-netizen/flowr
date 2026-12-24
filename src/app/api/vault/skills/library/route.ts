import { listLibrary, listLibraryBundles } from '@/lib/skills/install';
import { ok } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/** GET /api/vault/skills/library — the skills shipped with the app, grouped into bundles. */
export async function GET(): Promise<Response> {
  try {
    return ok({ bundles: listLibraryBundles(), skills: listLibrary() });
  } catch {
    return ok({ bundles: [], skills: [] });
  }
}
