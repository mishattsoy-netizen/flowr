import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson, type IdContext } from '@/lib/vault/http';
import type { MemoryPatch } from '@/lib/vault/repo/memories';
import type { MemoryFrontmatter } from '@/lib/vault/schemas';
import { appendActivity } from '@/lib/memory/activity';
import { fitMemoryBody, looksLikeSecret, sanitizeMemoryTitle, sanitizeTags } from '@/lib/memory/validate';
import { clampInt, MEMORY_PER_MEMORY_RANGE } from '@/lib/memory/budget';

export const dynamic = 'force-dynamic';

interface PatchBody {
  title?: unknown;
  body?: unknown;
  group?: unknown;
  tags?: unknown;
  priority?: unknown;
  pinned?: unknown;
  scope?: unknown;
  lifecycle?: unknown;
  status?: unknown;
  links?: unknown;
}

export async function GET(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  const memory = await svc.repo.getMemory(id);
  if (!memory) return fail(404, `memory not found: ${id}`);
  return ok({ memory });
}

export async function PATCH(req: Request, ctx: IdContext): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const { id } = await ctx.params;
    const current = await svc.repo.getMemory(id);
    if (!current) return fail(404, `memory not found: ${id}`);
    const body = await readJson<PatchBody>(req);
    const cfg = await svc.repo.getConfig();
    const per = clampInt(cfg.memory.per_memory_tokens, MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.max);
    const patch: MemoryPatch = {};

    if (body.title !== undefined) {
      if (typeof body.title !== 'string') return fail(400, 'title must be a string');
      const title = sanitizeMemoryTitle(body.title);
      if (!title) return fail(400, 'title is required');
      patch.title = title;
    }
    if (body.body !== undefined) {
      if (typeof body.body !== 'string') return fail(400, 'body must be a string');
      patch.body = fitMemoryBody(body.body, per);
    }
    if (body.group !== undefined) {
      if (typeof body.group !== 'string' || !body.group.trim()) return fail(400, 'group must be a string');
      const groups = await svc.repo.listGroups();
      const hit = groups.find((g) => g.name.toLowerCase() === body.group!.toString().trim().toLowerCase() || g.id.toLowerCase() === body.group!.toString().trim().toLowerCase());
      patch.group = hit ? hit.name : body.group.trim().slice(0, 40);
    }
    if (body.tags !== undefined) patch.tags = sanitizeTags(body.tags);
    if (body.priority !== undefined) {
      if (body.priority !== 'low' && body.priority !== 'normal' && body.priority !== 'high' && body.priority !== 'core') return fail(400, 'priority is invalid');
      patch.priority = body.priority;
    }
    if (body.pinned !== undefined) {
      if (typeof body.pinned !== 'boolean') return fail(400, 'pinned must be a boolean');
      patch.pinned = body.pinned;
    }
    if (body.status !== undefined) {
      if (body.status !== 'active' && body.status !== 'archived') return fail(400, 'status must be active or archived');
      patch.status = body.status;
    }
    if (body.scope && typeof body.scope === 'object') {
      const s = body.scope as Record<string, unknown>;
      if (s.type !== 'global' && s.type !== 'top-folder' && s.type !== 'subfolder') return fail(400, 'scope.type is invalid');
      patch.scope = { type: s.type, id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : null };
    }
    if (body.lifecycle && typeof body.lifecycle === 'object') {
      const l = body.lifecycle as Record<string, unknown>;
      const temporary = l.temporary === true;
      const activeUntil = typeof l.active_until === 'string' && l.active_until ? l.active_until : null;
      if (temporary && (!activeUntil || !Number.isFinite(Date.parse(activeUntil)))) {
        return fail(400, 'Temporary memories need an end date.');
      }
      patch.lifecycle = {
        temporary,
        active_from: typeof l.active_from === 'string' ? l.active_from : null,
        active_until: temporary ? activeUntil : null,
      };
    }
    if (body.links !== undefined && Array.isArray(body.links)) {
      patch.links = (body.links as unknown[])
        .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
        .map((l) => ({ to: String(l.to ?? '').slice(0, 300), label: String(l.label ?? '').slice(0, 120) }))
        .filter((l) => l.to)
        .slice(0, 8);
    }
    const nextTitle = patch.title ?? current.title;
    const nextBody = patch.body ?? current.body;
    if (looksLikeSecret(`${nextTitle}\n${nextBody}`)) return fail(400, 'This looks like a secret (key, token or password) and was not saved.');
    if (Object.keys(patch).length === 0) return fail(400, 'nothing to update');

    // User edits confirm the fact; archive/renew touch lifecycle without confirming.
    if (patch.body !== undefined || patch.title !== undefined || patch.scope !== undefined) {
      patch.last_confirmed = new Date().toISOString();
    }
    const memory = await svc.repo.updateMemory(id, patch);
    const action =
      patch.status === 'archived'
        ? 'archived'
        : patch.status === 'active' && current.status === 'archived'
          ? 'updated'
          : 'updated';
    await appendActivity(svc.vaultDir, {
      action,
      title: memory.title,
      memory_id: memory.id,
      detail: patch.status === 'active' && current.status === 'archived' ? 'Restored' : `${memory.tokens} tokens`,
    });
    return ok({ memory });
  } catch (err) {
    return fromError(err);
  }
}

export async function DELETE(_req: Request, ctx: IdContext): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const { id } = await ctx.params;
    const memory = await svc.repo.getMemory(id);
    if (!memory) return fail(404, `memory not found: ${id}`);
    await svc.repo.deleteMemory(id);
    await appendActivity(svc.vaultDir, {
      action: 'forgotten',
      title: memory.title,
      memory_id: memory.id,
      detail: 'Deleted from Memory',
    });
    return ok({ ok: true });
  } catch (err) {
    return fromError(err);
  }
}

export type { MemoryFrontmatter };
