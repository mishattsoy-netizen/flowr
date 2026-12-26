import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import { readPending, updatePendingProposal } from '@/lib/memory/store';
import { removePendingSkill, updatePendingSkill } from '@/lib/memory/store';
import { approvePendingProposal, discardPendingProposal } from '@/lib/memory/service';
import { appendActivity } from '@/lib/memory/activity';
import { clampInt, MEMORY_PER_MEMORY_RANGE } from '@/lib/memory/budget';
import { fitMemoryBody, looksLikeSecret, sanitizeTags } from '@/lib/memory/validate';
import {
  cleanDescription,
  skillSlug,
  structureError,
  writeAgentSkill,
  SKILL_WRITE_BODY_MAX_CHARS,
} from '@/lib/skills/agent';
import type { MemoryProposal, SkillProposal } from '@/lib/memory/types';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const file = await readPending(svc.vaultDir);
    return ok({ proposals: file.proposals, skills: file.skills ?? [] });
  } catch (err) {
    return fromError(err);
  }
}

interface PendingActionBody {
  id?: unknown;
  action?: unknown;
  edits?: unknown;
}

interface SkillEdits {
  name?: string;
  description?: string;
  body?: string;
  reason?: string;
}

/** Validate edits for a skill proposal with the same rules create_skill / update_skill use. */
function parseSkillEdits(raw: unknown): { edits: SkillEdits } | { error: string } {
  if (raw === undefined || raw === null) return { edits: {} };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'edits must be an object' };
  const e = raw as Record<string, unknown>;
  const edits: SkillEdits = {};
  if (typeof e.name === 'string') {
    const slug = skillSlug(e.name);
    if (!slug) {
      return { error: 'name must be a lowercase kebab-case slug — letters a–z and digits 0–9 joined by single dashes, max 64 characters.' };
    }
    edits.name = slug;
  }
  if (typeof e.description === 'string') {
    const d = cleanDescription(e.description);
    if ('error' in d) return { error: d.error };
    edits.description = d.description;
  }
  if (typeof e.body === 'string') {
    const body = e.body.trim();
    if (!body) return { error: 'body cannot be empty.' };
    if (body.length > SKILL_WRITE_BODY_MAX_CHARS) {
      return { error: `body is ${body.length} characters — the limit is ${SKILL_WRITE_BODY_MAX_CHARS}.` };
    }
    const se = structureError(body, 'body');
    if (se) return { error: se };
    edits.body = body;
  }
  if (typeof e.reason === 'string') edits.reason = e.reason.trim().slice(0, 240);
  return { edits };
}

/** Approve / discard / edit a pending skill proposal (5m.5b). Approving writes the skill (source: agent). */
async function handleSkillPending(
  vaultDir: string,
  skill: SkillProposal,
  action: 'approve' | 'discard' | 'edit',
  rawEdits: unknown,
): Promise<Response> {
  if (action === 'discard') {
    const discarded = await removePendingSkill(vaultDir, skill.id);
    if (!discarded) return fail(404, 'pending proposal not found');
    await appendActivity(vaultDir, {
      action: 'discarded',
      title: discarded.name,
      memory_id: null,
      chat_id: discarded.chat_id ?? null,
      detail: discarded.reason || 'Skill proposal discarded',
    });
    return ok({ ok: true, discarded });
  }
  const parsed = parseSkillEdits(rawEdits);
  if ('error' in parsed) return fail(400, parsed.error);
  const edits = parsed.edits;
  if (action === 'edit') {
    const updated = await updatePendingSkill(vaultDir, skill.id, edits);
    if (!updated) return fail(404, 'pending proposal not found');
    return ok({ proposal: updated });
  }
  // approve: write skills/<name>/SKILL.md with source: agent (same checks as create_skill)
  const merged = { ...skill, ...edits };
  const res = await writeAgentSkill(vaultDir, { name: merged.name, description: merged.description, body: merged.body });
  if (!res.ok) return fail(400, res.error);
  await removePendingSkill(vaultDir, skill.id);
  await appendActivity(vaultDir, {
    action: 'created',
    title: res.slug,
    memory_id: null,
    chat_id: skill.chat_id ?? null,
    detail: 'Skill created from Pending',
  });
  return ok({ ok: true, result: { title: res.slug, kind: 'skill', slug: res.slug } });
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

    // Skill proposals live in the same Pending queue but are handled by the skills path.
    const pendingFile = await readPending(svc.vaultDir);
    const pendingSkill = (pendingFile.skills ?? []).find((s) => s.id === id);
    if (pendingSkill) return await handleSkillPending(svc.vaultDir, pendingSkill, action, body.edits);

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
        if (s.type !== 'global' && s.type !== 'top-folder' && s.type !== 'subfolder') return fail(400, 'scope.type is invalid');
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
