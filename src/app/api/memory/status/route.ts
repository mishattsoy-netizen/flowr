import { promises as fs } from 'node:fs';
import path from 'node:path';
import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok } from '@/lib/vault/http';
import { listSkills } from '@/lib/vault/service';
import { getModelContextWindow } from '@/lib/agent/modelInfo';
import { buildSystemPrompt, AGENTS_MD_MAX_CHARS, PERSONALIZATION_MAX_CHARS, SKILL_DESCRIPTION_MAX_CHARS } from '@/lib/agent/prompt';
import { readActivity, readPending } from '@/lib/memory/store';
import { readReviewQueue } from '@/lib/agent/memoryReview';
import { selectMemories } from '@/lib/memory/context';
import { estimateMemoryTokens } from '@/lib/memory/budget';

export const dynamic = 'force-dynamic';

const FALLBACK_WINDOW = 8192;

export async function GET(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const { repo, vaultDir } = svc;
    const cfg = await repo.getConfig();
    const url = new URL(req.url);
    const queryWindow = Number(url.searchParams.get('contextWindow'));
    let contextWindow = Number.isFinite(queryWindow) && queryWindow > 0 ? Math.floor(queryWindow) : 0;
    if (!contextWindow) {
      const provider = cfg.model.provider;
      const base = provider === 'ollama' ? cfg.local.ollama_url : provider === 'lmstudio' ? cfg.local.lmstudio_url : undefined;
      const detected = await getModelContextWindow(provider, base, cfg.model.model).catch(() => null);
      contextWindow = detected && detected > 0 ? detected : FALLBACK_WINDOW;
    }

    const [memories, pending, activity, queue, groups] = await Promise.all([
      repo.listMemories(),
      readPending(vaultDir),
      readActivity(vaultDir, 8),
      readReviewQueue(vaultDir),
      repo.listGroups(),
    ]);
    const selection = selectMemories(memories, { memory: cfg.memory, contextWindow, query: '' });
    const budget = selection.budget;

    let agentsMd = '';
    try {
      agentsMd = await fs.readFile(path.join(vaultDir, 'AGENTS.md'), 'utf8');
    } catch {
      agentsMd = '';
    }
    const promptBase = buildSystemPrompt({
      vaultName: cfg.vault.name,
      vaultRoot: vaultDir,
    });
    const skills = listSkills(vaultDir).filter((s) => s.enabled);
    const skillChars = skills.reduce((n, s) => n + s.name.length + 4 + Math.min(s.description.length, SKILL_DESCRIPTION_MAX_CHARS + 1), 0);
    const instructionsChars = Math.min(cfg.personalization.instructions.trim().length, PERSONALIZATION_MAX_CHARS) + Math.min(cfg.personalization.about_you.trim().length, PERSONALIZATION_MAX_CHARS);
    const vaultGuideChars = Math.min(agentsMd.trim().length, AGENTS_MD_MAX_CHARS);
    const baseTokens = estimateMemoryTokens(promptBase);
    const segments = {
      systemAndTools: baseTokens,
      vaultGuide: Math.ceil(vaultGuideChars / 4),
      instructions: Math.ceil(instructionsChars / 4),
      skills: Math.ceil(skillChars / 4),
      memories: selection.tokens.total,
      dynamic: estimateMemoryTokens('<current_context>\nDate: Monday, January 1, 2026 · 12:00 (UTC)\n</current_context>'),
    };

    const now = Date.now();
    const active = memories.filter((m) => m.status === 'active');
    const stats = {
      total: memories.length,
      active: active.length,
      temporary: active.filter((m) => m.lifecycle?.temporary).length,
      archived: memories.filter((m) => m.status === 'archived').length,
      groups: groups.length,
      newThisWeek: memories.filter((m) => now - Date.parse(m.created) <= 7 * 86_400_000).length,
      expiringSoon: active.filter((m) => {
        if (!m.lifecycle?.temporary || !m.lifecycle.active_until) return false;
        const t = Date.parse(m.lifecycle.active_until);
        return Number.isFinite(t) && t > now && t - now <= 7 * 86_400_000;
      }).length,
    };

    return ok({
      settings: cfg.memory,
      personalization: cfg.personalization,
      model: { provider: cfg.model.provider, model: cfg.model.model, contextWindow },
      budget,
      used: { core: selection.tokens.core, total: selection.tokens.total, coreLimit: selection.tokens.coreLimit },
      segments,
      stats,
      pending: { count: pending.proposals.length + (pending.skills?.length ?? 0) },
      review: { queued: queue.jobs.length, lastReviewedAt: queue.lastReviewedAt },
      recentActivity: activity,
    });
  } catch (err) {
    return fromError(err);
  }
}
