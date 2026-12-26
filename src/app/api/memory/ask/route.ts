import { getVault } from '@/lib/vault/service';
import { fail, noVault, ok, readJson } from '@/lib/vault/http';
import { createModelClient } from '@/lib/agent/models';
import { readEnv } from '@/lib/vault/env';
import type { ModelClientConfig, ModelProviderId } from '@/lib/agent/models/types';
import { addPendingProposals, readPending } from '@/lib/memory/store';
import { normalizeProposal } from '@/lib/memory/service';
import { extractJsonObject } from '@/lib/agent/memoryReview';
import { queryTerms, scoreMemory } from '@/lib/memory/context';
import type { MemoryProposal, MemoryRecord } from '@/lib/memory/types';
import { sanitizeMemoryTitle } from '@/lib/memory/validate';
import { clampInt, MEMORY_PER_MEMORY_RANGE } from '@/lib/memory/budget';
import type { FlowrConfig } from '@/lib/vault/schemas';

export const dynamic = 'force-dynamic';

function modelCfg(cfg: FlowrConfig): ModelClientConfig {
  return {
    provider: cfg.model.provider as ModelProviderId,
    model: cfg.model.model,
    temperature: 0.2,
    ollamaUrl: cfg.local.ollama_url,
    lmstudioUrl: cfg.local.lmstudio_url,
  };
}

function validateTargets(proposals: MemoryProposal[], existing: MemoryRecord[]): MemoryProposal[] {
  const ids = new Set(existing.map((m) => m.id));
  const out: MemoryProposal[] = [];
  for (const p of proposals) {
    if (p.op !== 'create' && (!p.target_id || !ids.has(p.target_id))) continue;
    out.push(p);
  }
  return out.slice(0, 5);
}

export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<{ message?: unknown; target_memory_id?: unknown }>(req);
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const targetMemoryId = typeof body.target_memory_id === 'string' && body.target_memory_id.trim() ? body.target_memory_id.trim() : null;
    if (!message) return fail(400, 'message is required');
    if (message.length > 4000) return fail(400, 'message is too long (max 4000 characters)');
    const cfg = await svc.repo.getConfig();
    if (!cfg.model.model) return fail(400, 'Choose a model first (Settings → Models).');
    let model;
    try {
      model = createModelClient(modelCfg(cfg), readEnv(svc.vaultDir));
    } catch (err) {
      return fail(400, err instanceof Error ? err.message : 'Model is not configured.');
    }

    const per = clampInt(cfg.memory.per_memory_tokens, MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.max);
    const all = (await svc.repo.listMemories()).filter((m) => m.status === 'active');
    const targetMemory = targetMemoryId ? all.find((m) => m.id === targetMemoryId) ?? null : null;
    if (targetMemoryId && !targetMemory) return fail(404, 'memory not found');
    const terms = queryTerms(message);
    const ranked = all
      .map((m) => ({ m, s: scoreMemory(m, terms) }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.m);
    const contextMemories = targetMemory ? [targetMemory] : ranked.slice(0, 60);
    const groups = (await svc.repo.listGroups()).map((g) => g.name);
    const known = contextMemories.length
      ? contextMemories.map((m) => `id=${m.id} | ${m.title} | group=${m.group} | tags=${m.tags.join(',')} | ${m.body.replace(/\s+/g, ' ').slice(0, 400)}`).join('\n')
      : '(no memories yet)';

    const system = `You manage the user's long-term memories for Flowr, a local assistant. The user asks you in plain language to change their memories (add, update, merge, forget, archive, ask what you know).
Use only the memories listed below. Never invent target ids. Never store secrets (API keys, passwords, tokens).
Groups: ${groups.join(', ')}.
Return ONLY a JSON object: {"ops":[{...}]} with at most 5 ops, or {"ops":[]} when no change is needed (a pure question). Each op:
{"op":"create|update|merge|archive|forget","target_id":null or existing id,"title":"...","body":"...","group":"...","tags":["..."],"priority":"low|normal|high","pinned":false,"scope":{"type":"global|top-folder|subfolder","id":null},"ttl_days":null,"reason":"short why"}
- create: new memory; update/merge: target_id required; archive/forget: target_id required.
- Keep memories short (one idea) and preserve existing facts unless the user asks to change them.
- If the user asks to forget something, use forget for exact matches; archive if they only want it hidden.
${targetMemory ? `\nSPECIFIC MEMORY REQUEST: the user is asking about exactly this memory: id=${targetMemory.id} | title=${targetMemory.title}.\nUse target_id="${targetMemory.id}" for update/merge/archive/forget. Do not touch other memories unless the user explicitly asks.` : ''}
No prose outside JSON.`;

    const res = await model.chat({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `Current memories:\n${known}\n\nUser request: ${message}` },
      ],
    });
    const parsed = extractJsonObject(res.text ?? '');
    const rawOps = Array.isArray(parsed?.ops) ? (parsed!.ops as unknown[]) : [];
    let proposals = rawOps
      .filter((o): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o))
      .slice(0, 5)
      .map((o) => normalizeProposal({ ...o, reason: typeof o.reason === 'string' && o.reason ? `Ask Flowr: ${o.reason}` : 'Ask Flowr' }, { chatId: null, perMemoryTokens: per }))
      .filter((p): p is MemoryProposal => !!p);
    proposals = validateTargets(proposals, all);
    if (targetMemoryId) {
      proposals = proposals.filter((p) => p.op === 'create' ? false : p.target_id === targetMemoryId);
    }

    // Dedupe against existing pending proposals (same op/target/title) before adding.
    const pending = await readPending(svc.vaultDir);
    const existingKeys = new Set(pending.proposals.map((p) => `${p.op}:${p.target_id ?? ''}:${sanitizeMemoryTitle(p.title).toLowerCase()}`));
    const fresh = proposals.filter((p) => !existingKeys.has(`${p.op}:${p.target_id ?? ''}:${sanitizeMemoryTitle(p.title).toLowerCase()}`));
    const added = await addPendingProposals(svc.vaultDir, fresh);
    return ok({
      proposals: added,
      message: added.length ? '' : 'Nothing to change — no memories were edited.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return fail(/key|model|provider/i.test(msg) ? 400 : 500, msg);
  }
}
