import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import { readPending } from '@/lib/memory/store';
import { approvePendingProposal, discardPendingProposal } from '@/lib/memory/service';
import { clampInt, MEMORY_PER_MEMORY_RANGE } from '@/lib/memory/budget';
import { fitMemoryBody, looksLikeSecret, sanitizeTags } from '@/lib/memory/validate';
import { updatePendingProposal } from '@/lib/memory/store';
import type { MemoryProposal } from '@/lib/memory/types';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const file = await readPending(svc.vaultDir);
    return ok({ proposals: file.proposals });
  } catch (err) {
    return fromError(err);
  }
}

interface PendingActionBody {
  id?: unknown;
  action?: unknown;
  edits?: unknown;
}

export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<PendingActionBody>(req);
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!id) return fail(400, 'id is required');
    const action = body.action;
    if (action !== 'approve' && action !== 'discard' && action !== 'edit') return fail(400, 'action must be approve, discard or edit');
    const cfg = await svc.repo.getConfig();
    const per = clampInt(cfg.memory.per_memory_tokens, MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.max);

    if (action === 'discard') {
      const discarded = await discardPendingProposal(svc.repo, svc.vaultDir, id);
      return ok({ ok: true, discarded });
    }

    const editsRaw = body.edits && typeof body.edits === 'object' && !Array.isArray(body.edits) ? (body.edits as Record<string, unknown>) : null;
    const edits: Partial<MemoryProposal> = {};
    if (editsRaw) {
      if (typeof editsRaw.title === 'string') edits.title = editsRaw.title.trim().slice(0, 120);
      if (typeof editsRaw.body === 'string') edits.body = fitMemoryBody(editsRaw.body, per);
      if (typeof editsRaw.group === 'string') edits.group = editsRaw.group.trim().slice(0, 40);
      if (Array.isArray(editsRaw.tags)) edits.tags = sanitizeTags(editsRaw.tags);
      if (editsRaw.priority === 'low' || editsRaw.priority === 'normal' || editsRaw.priority === 'high' || editsRaw.priority === 'core') edits.priority = editsRaw.priority;
      if (typeof editsRaw.pinned === 'boolean') edits.pinned = editsRaw.pinned;
      if (typeof editsRaw.reason === 'string') edits.reason = editsRaw.reason.trim().slice(0, 240);
      if (editsRaw.lifecycle && typeof editsRaw.lifecycle === 'object') {
        const l = editsRaw.lifecycle as Record<string, unknown>;
        const temporary = l.temporary === true;
        const activeUntil = typeof l.active_until === 'string' && l.active_until ? l.active_until : null;
        if (temporary && (!activeUntil || !Number.isFinite(Date.parse(activeUntil)))) {
          return fail(400, 'Temporary memories need an end date.');
        }
        edits.lifecycle = {
          temporary,
          active_from: typeof l.active_from === 'string' ? l.active_from : null,
          active_until: temporary ? activeUntil : null,
        };
      }
      if (editsRaw.scope && typeof editsRaw.scope === 'object') {
        const s = editsRaw.scope as Record<string, unknown>;
        if (s.type !== 'global' && s.type !== 'workspace' && s.type !== 'folder') return fail(400, 'scope.type is invalid');
        edits.scope = { type: s.type, id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : null };
      }
    }
    if (edits.title !== undefined && !edits.title) return fail(400, 'title is required');
    if (edits.title || edits.body) {
      if (looksLikeSecret(`${edits.title ?? ''}\n${edits.body ?? ''}`)) return fail(400, 'This looks like a secret (key, token or password) and was not saved.');
    }

    if (action === 'edit') {
      const updated = await updatePendingProposal(svc.vaultDir, id, edits);
      if (!updated) return fail(404, 'pending proposal not found');
      return ok({ proposal: updated });
    }

    const result = await approvePendingProposal(svc.repo, svc.vaultDir, per, id, Object.keys(edits).length ? edits : undefined);
    return ok({ ok: true, result });
  } catch (err) {
    return fromError(err);
  }
}
