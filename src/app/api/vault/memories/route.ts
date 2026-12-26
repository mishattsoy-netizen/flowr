import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import type { MemoryFrontmatter } from '@/lib/vault/schemas';
import { expireMemories, readActivity, readPending } from '@/lib/memory/store';
import { readReviewQueue } from '@/lib/agent/memoryReview';
import { appendActivity } from '@/lib/memory/activity';
import { fitMemoryBody, looksLikeSecret, sanitizeMemoryTitle, sanitizeTags } from '@/lib/memory/validate';
import { clampInt, MEMORY_PER_MEMORY_RANGE } from '@/lib/memory/budget';

export const dynamic = 'force-dynamic';

export interface CreateMemoryBody {
  title?: unknown;
  body?: unknown;
  group?: unknown;
  tags?: unknown;
  priority?: unknown;
  pinned?: unknown;
  scope?: unknown;
  lifecycle?: unknown;
  links?: unknown;
}

const PRIORITIES = new Set(['low', 'normal', 'high', 'core']);

export async function GET(): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    await expireMemories(svc.repo, svc.vaultDir);
    const [memories, groups, pending, activity, queue, cfg] = await Promise.all([
      svc.repo.listMemories(),
      svc.repo.listGroups(),
      readPending(svc.vaultDir),
      readActivity(svc.vaultDir, 60),
      readReviewQueue(svc.vaultDir),
      svc.repo.getConfig(),
    ]);
    return ok({
      memories,
      groups,
      pending: pending.proposals,
      pendingSkills: pending.skills ?? [],
      activity,
      review: { queued: queue.jobs.length, lastReviewedAt: queue.lastReviewedAt },
      settings: cfg.memory,
    });
  } catch (err) {
    return fromError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<CreateMemoryBody>(req);
    const title = sanitizeMemoryTitle(typeof body.title === 'string' ? body.title : '');
    if (!title) return fail(400, 'title is required');
    const rawBody = typeof body.body === 'string' ? body.body.trim() : '';
    if (looksLikeSecret(`${title}\n${rawBody}`)) return fail(400, 'This looks like a secret (key, token or password) and was not saved.');
    const cfg = await svc.repo.getConfig();
    const per = clampInt(cfg.memory.per_memory_tokens, MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.max);
    const groups = await svc.repo.listGroups();
    const groupInput = typeof body.group === 'string' ? body.group.trim() : 'Other';
    const groupHit = groups.find((g) => g.name.toLowerCase() === groupInput.toLowerCase() || g.id.toLowerCase() === groupInput.toLowerCase());
    const priority = typeof body.priority === 'string' && PRIORITIES.has(body.priority) ? (body.priority as MemoryFrontmatter['priority']) : 'normal';
    const scopeRaw = body.scope && typeof body.scope === 'object' ? (body.scope as Record<string, unknown>) : {};
    const scopeRawType = scopeRaw.type;
    const scopeType =
      scopeRawType === 'top-folder' || scopeRawType === 'workspace' ? 'top-folder'
      : scopeRawType === 'subfolder' || scopeRawType === 'folder' ? 'subfolder'
      : 'global';
    const lifeRaw = body.lifecycle && typeof body.lifecycle === 'object' ? (body.lifecycle as Record<string, unknown>) : {};
    const temporary = lifeRaw.temporary === true;
    const activeUntil = typeof lifeRaw.active_until === 'string' && lifeRaw.active_until ? lifeRaw.active_until : null;
    if (temporary && (!activeUntil || !Number.isFinite(Date.parse(activeUntil)))) {
      return fail(400, 'Temporary memories need an end date.');
    }
    const created = await svc.repo.createMemory({
      title,
      body: fitMemoryBody(rawBody, per),
      group: groupHit ? groupHit.name : 'Other',
      tags: sanitizeTags(body.tags),
      priority,
      pinned: body.pinned === true,
      scope: { type: scopeType, id: typeof scopeRaw.id === 'string' ? scopeRaw.id : null },
      lifecycle: {
        temporary,
        active_from: null,
        active_until: temporary ? activeUntil : null,
      },
      source: { created_by: 'user', chat_id: null, note_paths: [] },
      links: Array.isArray(body.links)
        ? (body.links as unknown[])
            .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
            .map((l) => ({ to: String(l.to ?? '').slice(0, 300), label: String(l.label ?? '').slice(0, 120) }))
            .filter((l) => l.to)
            .slice(0, 8)
        : [],
    });
    await appendActivity(svc.vaultDir, {
      action: 'created',
      title: created.title,
      memory_id: created.id,
      detail: `${created.tokens} tokens · ${created.group}`,
    });
    return ok({ memory: created });
  } catch (err) {
    return fromError(err);
  }
}
