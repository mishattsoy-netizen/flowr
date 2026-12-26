import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { newId, type FlowrConfig } from '@/lib/vault/schemas';
import type { VaultRepo } from '@/lib/vault/repo';
import type { ModelClient, ModelClientConfig, ModelEnv, ModelProviderId } from '@/lib/agent/models/types';
import type { MemoryProposal, MemoryRecord, SkillProposal } from '@/lib/memory/types';
import { queryTerms, scoreMemory } from '@/lib/memory/context';
import { sanitizeMemoryTitle } from '@/lib/memory/validate';
import {
  addPendingProposals,
  addPendingSkills,
  expireMemories,
  readJsonFile,
  readPending,
  MEMORY_QUEUE_REL,
  writeJsonFile,
} from '@/lib/memory/store';
import { applyMemoryOp, normalizeProposal } from '@/lib/memory/service';
import { appendActivity } from '@/lib/memory/activity';
import { DEFAULT_MEMORY_GROUPS } from '@/lib/memory/groups';
import { listSkills, type SkillInfo } from '@/lib/vault/skills';
import { normalizeSkillProposal } from '@/lib/skills/agent';

export interface MemoryReviewJob {
  id: string
  chatId: string
  userText: string
  assistantText: string
  createdAt: string
  /** Retry bookkeeping (Slice 5d.4): a failed job stays queued until 3 attempts, then drops. */
  attempts?: number
  lastError?: string
  failedAt?: string
}

export interface MemoryReviewQueueFile {
  jobs: MemoryReviewJob[];
  /** chatId → number of user turns since the last queued review. */
  turnsSinceReview: Record<string, number>;
  lastReviewedAt: Record<string, string>;
}

const EMPTY_QUEUE: MemoryReviewQueueFile = { jobs: [], turnsSinceReview: {}, lastReviewedAt: {} };

export async function readReviewQueue(vaultDir: string): Promise<MemoryReviewQueueFile> {
  const q = await readJsonFile<Partial<MemoryReviewQueueFile>>(vaultDir, MEMORY_QUEUE_REL, EMPTY_QUEUE);
  // Always return fresh arrays/objects: the fallback constant must never be mutated across vaults.
  return {
    jobs: Array.isArray(q.jobs) ? [...q.jobs] : [],
    turnsSinceReview: q.turnsSinceReview && typeof q.turnsSinceReview === 'object' ? { ...q.turnsSinceReview } : {},
    lastReviewedAt: q.lastReviewedAt && typeof q.lastReviewedAt === 'object' ? { ...q.lastReviewedAt } : {},
  };
}

async function writeReviewQueue(vaultDir: string, q: MemoryReviewQueueFile): Promise<void> {
  const latest = Object.fromEntries(Object.entries(q.turnsSinceReview).slice(-100));
  const jobs = q.jobs.slice(-20);
  await writeJsonFile(vaultDir, MEMORY_QUEUE_REL, { ...q, turnsSinceReview: latest, jobs });
}

/** Resume a persisted review queue after restart / health check (never called in tests unless injected). */
export async function resumeMemoryReviewQueue(
  repo: VaultRepo,
  vaultDir: string,
  deps: MemoryReviewDeps,
): Promise<{ queued: number }> {
  try {
    const queue = await readReviewQueue(vaultDir);
    if (!queue.jobs.length) return { queued: 0 };
    void processMemoryReviewQueue(repo, vaultDir, deps).catch(() => {});
    return { queued: queue.jobs.length };
  } catch {
    return { queued: 0 };
  }
}

/** Reset failed-attempt counters so the queue can be retried from the UI. */
export async function resetReviewAttempts(vaultDir: string): Promise<void> {
  const queue = await readReviewQueue(vaultDir);
  queue.jobs = queue.jobs.map(({ attempts: _a, lastError: _l, failedAt: _f, ...job }) => job);
  await writeReviewQueue(vaultDir, queue);
}

/** Clear all queued review jobs (keeps cadence counters). */
export async function clearReviewQueue(vaultDir: string): Promise<void> {
  const queue = await readReviewQueue(vaultDir);
  queue.jobs = [];
  await writeReviewQueue(vaultDir, queue);
}

const EXPLICIT_RE =
  /\b(?:remember|memorize|keep in mind|note (?:this|that)|don'?t forget|from now on|my preference|i prefer|i always|i never|i hate|i love|i like|i dislike|call me|my name is)\b|запомни|не забывай|с этого момента|мне нравится|я предпочитаю|я люблю|ненавижу|меня зовут/i;
const PERSONAL_RE =
  /\b(?:i am|i'?m|my |i work|i live|i study|i use|i want|i need|i enjoy|i usually|i don'?t|i can'?t|i'?m learning|i build)\b|меня|мне|мой |моя |мои |я работаю|я живу|я учусь|я использую|я хочу|я люблю/i;
const TASK_ONLY_RE =
  /^(?:please\s+)?(?:create|write|make|add|find|search|list|summari[sz]e|read|open|delete|remove|fix|run|show|explain|translate|rewrite|update|rename|move|copy|compress|check|help me)\b|^(?:создай|напиши|найди|удали|исправь|запусти|покажи|объясни|переведи|обнови|проверь)\b/i;

export interface GateResult {
  queue: boolean;
  reason: 'explicit' | 'personal' | 'cadence' | 'off' | 'task-only' | 'waiting';
}

/** Saving-slider gate (pure). */
export function reviewGate(input: {
  saving: FlowrConfig['memory']['saving'];
  userText: string;
  assistantText: string;
  turnsSinceReview: number;
}): GateResult {
  if (input.saving === 'off') return { queue: false, reason: 'off' };
  const user = (input.userText ?? '').trim();
  const assistant = (input.assistantText ?? '').trim();
  if (!user || !assistant) return { queue: false, reason: 'waiting' };
  const explicit = EXPLICIT_RE.test(user);
  const personal = PERSONAL_RE.test(user);
  const taskOnly = TASK_ONLY_RE.test(user);
  if (input.saving === 'low') return explicit ? { queue: true, reason: 'explicit' } : { queue: false, reason: 'waiting' };
  if (input.saving === 'often') {
    if (explicit) return { queue: true, reason: 'explicit' };
    if (!taskOnly && personal) return { queue: true, reason: 'personal' };
    if (user.length >= 40 && !taskOnly) return { queue: true, reason: 'cadence' };
    return { queue: false, reason: 'task-only' };
  }
  // default: meaningful turns, not every turn
  if (explicit) return { queue: true, reason: 'explicit' };
  if (taskOnly) return { queue: false, reason: 'task-only' };
  if (personal && input.turnsSinceReview >= 2) return { queue: true, reason: 'personal' };
  if (input.turnsSinceReview >= 6) return { queue: true, reason: 'cadence' };
  return { queue: false, reason: personal ? 'waiting' : 'task-only' };
}

function modelConfigFrom(cfg: FlowrConfig, override: FlowrConfig['memory']['background_model']): ModelClientConfig {
  if (override === 'auto') {
    return {
      provider: cfg.model.provider as ModelProviderId,
      model: cfg.model.model,
      temperature: 0.2,
      ollamaUrl: cfg.local.ollama_url,
      lmstudioUrl: cfg.local.lmstudio_url,
    };
  }
  return {
    provider: override.provider as ModelProviderId,
    model: override.model,
    temperature: 0.2,
    ollamaUrl: cfg.local.ollama_url,
    lmstudioUrl: cfg.local.lmstudio_url,
  };
}

export function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidates = [trimmed, fenced?.[1]?.trim() ?? ''];
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));
  for (const c of candidates) {
    if (!c) continue;
    try {
      const v = JSON.parse(c) as unknown;
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
      if (Array.isArray(v)) return { ops: v };
    } catch {
      // try next candidate
    }
  }
  return null;
}

export interface ReviewSkillCandidate {
  name: string;
  description: string;
  body: string;
}

/** Max skill bodies handed to the review model (keeps the background prompt small). */
const REVIEW_SKILL_CANDIDATES = 3;
const REVIEW_SKILL_BODY_CHARS = 6000;

/**
 * Top installed skills closest to the turn text (by term overlap), with their bodies — so the
 * review can tell whether a repeatable procedure already has a skill (5m.5b).
 */
export async function pickSkillCandidates(
  vaultDir: string,
  text: string,
  max = REVIEW_SKILL_CANDIDATES,
): Promise<ReviewSkillCandidate[]> {
  const enabled = listSkills(vaultDir).filter((s) => s.enabled);
  if (!enabled.length) return [];
  const terms = queryTerms(text);
  const scored: Array<{ s: SkillInfo; score: number; body: string }> = [];
  for (const s of enabled) {
    let body = '';
    try {
      const raw = await fs.readFile(path.join(vaultDir, 'skills', s.dir, 'SKILL.md'), 'utf8');
      const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
      body = (m ? raw.slice(m[0].length) : raw).trim();
    } catch {
      continue;
    }
    const hay = `${s.name} ${s.description} ${body.slice(0, 4000)}`.toLowerCase();
    let score = 0;
    for (const t of terms) if (hay.includes(t)) score++;
    scored.push({ s, score, body });
  }
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.s.name.localeCompare(b.s.name))
    .slice(0, max)
    .map((x) => ({ name: x.s.name, description: x.s.description, body: x.body.slice(0, REVIEW_SKILL_BODY_CHARS) }));
}

export function buildReviewPrompt(input: {
  userText: string;
  assistantText: string;
  memories: MemoryRecord[];
  groups: string[];
  maxOps?: number;
  pending?: MemoryProposal[];
  /** All installed skills, short form ("name — description"), so the review never duplicates one. */
  skillNames?: string[];
  /** Closest existing skills with their bodies (shape examples + duplicate guard). */
  skillCandidates?: ReviewSkillCandidate[];
  /** Titles of every active memory, so a proposal does not repeat one outside the known list. */
  memoryTitles?: string[];
}): { system: string; user: string } {
  const maxChars = 4000;
  const user = input.userText.trim().slice(0, maxChars);
  // Only the user's own statements are memory candidates; the assistant reply is context,
  // and a long reply must not be re-extracted as "facts" (e.g. Flowr quirks the model invented).
  const assistant = input.assistantText.trim().slice(0, 800);
  const pending = input.pending ?? [];
  const knownLines = [
    ...input.memories.map(
      (m) => `id=${m.id} | ${m.title} | group=${m.group} | tags=${m.tags.join(',')} | ${m.body.replace(/\s+/g, ' ').slice(0, 320)}`,
    ),
    ...pending.map(
      (p) => `PENDING (not approved yet) | ${p.title} | group=${p.group} | ${p.body.replace(/\s+/g, ' ').slice(0, 240)}`,
    ),
  ];
  const known = knownLines.length ? knownLines.join('\n') : '(none yet)';
  const system = `You review ONE conversation turn and propose durable long-term memories for a personal assistant, and rarely a reusable skill.
Only save information that helps future conversations:
- explicit user requests to remember something
- stable preferences, likes/dislikes, communication style, tone, working habits
- facts about the user (name, work, study, languages, tools, hobbies, projects) only if the user clearly stated them about themselves
- corrections the user made ("no, I prefer X")
Store ONLY facts, preferences or corrections the USER stated in their own message. Never create memories from the assistant's reply, and never save the assistant's claims about Flowr, the app, files, folders, tools, bugs, quirks or capabilities.
Never save: secrets, API keys, passwords, one-off task requests, temporary context, or anything you would have to guess.
Do not duplicate anything already in Known memories or PENDING proposals.
One idea per memory, short and specific (title + 1-3 sentences). Reuse/update an existing memory when it already covers the fact.
Groups available: ${input.groups.join(', ')}.
Return ONLY a JSON object: {"ops":[{...}]} with at most ${input.maxOps ?? 4} memory ops plus at most ONE skill op. A memory op:
{"op":"create|update|merge|archive|forget","target_id":null or existing id,"title":"...","body":"...","group":"...","tags":["..."],"priority":"low|normal|high","pinned":false,"scope":{"type":"global|top-folder|subfolder","id":null},"ttl_days":null,"reason":"short why"}
- update/merge require target_id; use merge when combining a new fact into an existing memory.
- ttl_days only for clearly temporary facts (otherwise null).
- A skill op (rare, at most one): {"op":"skill","name":"kebab-case-slug","description":"Use when … (single line, 300 characters max, no colon)","body":"full Markdown body","reason":"short why"}
  Propose a skill ONLY when the user turn worked out a repeatable multi-step procedure or explicitly asked to remember how to do something ("remember how to do this", "next time do it this way"), and no installed skill below already covers it. A skill is a procedure (steps, rules, pitfalls) — facts, preferences and corrections are memory ops, never skills. Never propose a skill for a one-off task.
  The skill body MUST pass this structure check (a body that fails is rejected): a "# " title line; at least 3 "## " sections; a "## When to Use" section; a "## Rules" or "## The Iron Law" section; a "## Common rationalizations" section (table: Excuse | Reality); a "## Red flags" section; a numbered process with at least 3 steps; at least 1,000 characters. Keep it concise (6000 characters max) and do not include YAML frontmatter. Follow the shape of the candidate skills shown. Skill ops always wait in the user's Pending queue for approval — they are never applied silently.
- No ops if nothing qualifies: {"ops":[]}. No prose.`;
  const extra: string[] = [];
  const titles = (input.memoryTitles ?? []).slice(0, 80);
  if (titles.length) extra.push(`All active memory titles (do not duplicate):\n${titles.join(' | ')}`);
  const skillList = (input.skillNames ?? []).slice(0, 60);
  if (skillList.length) extra.push(`Installed skills (do NOT propose a duplicate of these):\n${skillList.map((s) => `- ${s}`).join('\n')}`);
  const candidateBlocks = (input.skillCandidates ?? [])
    .slice(0, REVIEW_SKILL_CANDIDATES)
    .map((s) => `### ${s.name}\n${s.body}`)
    .join('\n\n');
  if (candidateBlocks) {
    extra.push(`Closest existing skills — full instructions (follow their shape when writing a skill op):\n${candidateBlocks}`);
  }
  const userMsg = `Known memories and pending proposals:\n${known}\n\n${extra.length ? `${extra.join('\n\n')}\n\n` : ''}Conversation turn:\nUser: ${user}\nAssistant: ${assistant}`;
  return { system, user: userMsg };
}

function validateProposalTargets(
  proposals: MemoryProposal[],
  existing: MemoryRecord[],
  pending: MemoryProposal[] = [],
): MemoryProposal[] {
  const ids = new Set(existing.map((m) => m.id));
  const titles = new Set(existing.map((m) => m.title.toLowerCase()));
  const pendingTitles = new Set(pending.map((p) => sanitizeMemoryTitle(p.title).toLowerCase()));
  const out: MemoryProposal[] = [];
  const seen = new Set<string>();
  for (const p of proposals) {
    if (p.op !== 'create' && (!p.target_id || !ids.has(p.target_id))) continue;
    const normTitle = sanitizeMemoryTitle(p.title).toLowerCase();
    if (p.op === 'create' && pendingTitles.has(normTitle)) continue;
    const key = `${p.op}:${p.target_id ?? ''}:${normTitle}:${p.body.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 120)}`;
    if (seen.has(key)) continue;
    if (p.op === 'create' && titles.has(p.title.toLowerCase())) {
      // Duplicate of an existing memory: turn it into an update of that memory instead of skipping.
      const hit = existing.find((m) => m.title.toLowerCase() === p.title.toLowerCase());
      if (hit) {
        out.push({ ...p, op: 'update', target_id: hit.id });
        seen.add(key);
        continue;
      }
    }
    seen.add(key);
    out.push(p);
  }
  return out.slice(0, 4);
}

export interface MemoryReviewDeps {
  createModel: (cfg: ModelClientConfig, env: ModelEnv) => ModelClient;
  readEnv: (vaultDir: string) => Record<string, string>;
  now?: () => Date;
}

/** Process queued review jobs for a vault (single worker per vault; failures never reach the chat). */
export async function processMemoryReviewQueue(
  repo: VaultRepo,
  vaultDir: string,
  deps: MemoryReviewDeps,
): Promise<void> {
  const running = (globalThis as { __flowrMemoryReview?: Map<string, Promise<void>> }).__flowrMemoryReview ?? new Map<string, Promise<void>>();
  (globalThis as { __flowrMemoryReview?: Map<string, Promise<void>> }).__flowrMemoryReview = running;
  if (running.has(vaultDir)) return;
  const worker = (async () => {
    try {
      const cfg = await repo.getConfig();
      const queue = await readReviewQueue(vaultDir);
      if (!queue.jobs.length) return;
      let model: ModelClient | null = null;
      try {
        model = deps.createModel(modelConfigFrom(cfg, cfg.memory.background_model), deps.readEnv(vaultDir));
      } catch {
        model = null;
      }
      while (queue.jobs.length) {
        const job = queue.jobs[0];
        if (!model) {
          // Keep the job for retry; mark the failure instead of silently dropping it.
          const failed: MemoryReviewJob = {
            ...job,
            attempts: (job.attempts ?? 0) + 1,
            lastError: 'Background model is not configured.',
            failedAt: (deps.now?.() ?? new Date()).toISOString(),
          };
          if (failed.attempts! >= 3) queue.jobs.shift();
          else queue.jobs[0] = failed;
          await writeReviewQueue(vaultDir, queue).catch(() => {});
          break;
        }
        let stopAfterFailure = false
        try {
          await expireMemories(repo, vaultDir, deps.now?.() ?? new Date());
          const all = (await repo.listMemories()).filter((m) => m.status === 'active');
          const terms = queryTerms(`${job.userText}\n${job.assistantText}`);
          const candidates = all
            .map((m) => ({ m, s: scoreMemory(m, terms) }))
            .sort((a, b) => b.s - a.s)
            .slice(0, 10)
            .map((x) => x.m);
          const cfgNow = await repo.getConfig();
          const groups = (await repo.listGroups()).map((g) => g.name);
          const pendingNow = (await readPending(vaultDir)).proposals;
          const installedSkills = listSkills(vaultDir).filter((s) => s.enabled);
          const skillNames = installedSkills.map((s) => `${s.name} — ${s.description.slice(0, 90)}`);
          const skillCandidates = await pickSkillCandidates(vaultDir, `${job.userText}\n${job.assistantText}`);
          const prompt = buildReviewPrompt({
            userText: job.userText,
            assistantText: job.assistantText,
            memories: candidates,
            groups: groups.length ? groups : DEFAULT_MEMORY_GROUPS.map((g) => g.name),
            pending: pendingNow,
            skillNames,
            skillCandidates,
            memoryTitles: all.map((m) => m.title),
          });
          const res = await model.chat({
            messages: [
              { role: 'system', content: prompt.system },
              { role: 'user', content: prompt.user },
            ],
          });
          const parsed = extractJsonObject(res.text ?? '');
          const isSkillOp = (o: unknown): o is Record<string, unknown> =>
            !!o && typeof o === 'object' && !Array.isArray(o) && (o as Record<string, unknown>).op === 'skill';
          const opsAll = Array.isArray(parsed?.ops) ? (parsed!.ops as unknown[]) : [];
          const rawSkillOps = opsAll.filter(isSkillOp);
          const rawOps = opsAll.filter((o) => !isSkillOp(o));
          let proposals = rawOps
            .filter((o): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o))
            .slice(0, 5)
            .map((o) => normalizeProposal(o, { chatId: job.chatId, perMemoryTokens: cfgNow.memory.per_memory_tokens }))
            .filter((p): p is MemoryProposal => !!p);
          const freshAll = await repo.listMemories();
          proposals = validateProposalTargets(proposals, freshAll, (await readPending(vaultDir)).proposals);
          if (proposals.length) {
            if (cfgNow.memory.ask_before) {
              await addPendingProposals(vaultDir, proposals);
            } else {
              for (const p of proposals) {
                try {
                  const applied = await applyMemoryOp(
                    repo,
                    cfgNow.memory.per_memory_tokens,
                    p.op,
                    { ...p, target_id: p.target_id ?? null },
                    { created_by: 'agent', chat_id: job.chatId },
                  );
                  await appendActivity(vaultDir, {
                    action: p.op === 'create' ? 'created' : p.op === 'merge' ? 'merged' : p.op === 'archive' ? 'archived' : p.op === 'forget' ? 'forgotten' : 'updated',
                    title: applied.title,
                    memory_id: applied.memory?.id ?? p.target_id ?? null,
                    chat_id: job.chatId,
                    detail: p.reason || 'Learned from chat',
                  });
                } catch {
                  // one bad op never blocks the rest
                }
              }
            }
          }
          // Skill proposals (5m.5b): validated like create_skill and ALWAYS queued for approval
          // (never applied silently, whatever ask_before says), at most one per review.
          if (rawSkillOps.length) {
            const pendingSkillsNow = (await readPending(vaultDir)).skills ?? [];
            const knownSkillKeys = new Set(
              listSkills(vaultDir).flatMap((s) => [s.name.toLowerCase(), s.dir.toLowerCase()]),
            );
            const skillProposals = rawSkillOps
              .slice(0, 1)
              .map((o) => normalizeSkillProposal(o, { chatId: job.chatId }))
              .filter((p): p is SkillProposal => !!p)
              .filter(
                (p) =>
                  !knownSkillKeys.has(p.name.toLowerCase()) &&
                  !pendingSkillsNow.some((ps) => ps.name.toLowerCase() === p.name.toLowerCase()),
              );
            if (skillProposals.length) await addPendingSkills(vaultDir, skillProposals);
          }
        } catch (e) {
          // review failure is silent to the chat but recorded on the job for retry/clear UI
          const attempted: MemoryReviewJob = {
            ...job,
            attempts: (job.attempts ?? 0) + 1,
            lastError: (e instanceof Error ? e.message : String(e)).slice(0, 300),
            failedAt: (deps.now?.() ?? new Date()).toISOString(),
          };
          if (attempted.attempts! >= 3) {
            queue.jobs.shift()
            stopAfterFailure = true
          } else {
            queue.jobs[0] = attempted
            stopAfterFailure = true
          }
        } finally {
          if (!stopAfterFailure) queue.jobs.shift()
          await writeReviewQueue(vaultDir, queue).catch(() => {});
        }
        if (stopAfterFailure) break
      }
    } catch {
      // ignore queue-level issues
    } finally {
      running.delete(vaultDir);
    }
  })();
  running.set(vaultDir, worker);
  await worker;
  // A job may have been queued while the worker was finishing — pick up fresh leftovers only
  // (failed jobs wait for resume/retry so this cannot spin).
  try {
    const left = await readReviewQueue(vaultDir);
    if (left.jobs.some((j) => !j.lastError)) void processMemoryReviewQueue(repo, vaultDir, deps);
  } catch {
    // best effort
  }
}

export interface ScheduleReviewInput extends MemoryReviewDeps {
  repo: VaultRepo;
  vaultDir: string;
  chatId: string | null;
  userText: string;
  assistantText: string;
  /** Override only for tests. */
  cfg?: FlowrConfig;
}

/**
 * Called after a saved chat turn finishes. Applies the saving-slider gate, records a
 * durable job in the review queue and lets the single vault worker process it.
 */
export async function scheduleMemoryReview(input: ScheduleReviewInput): Promise<{ queued: boolean; reason: string }> {
  try {
    if (!input.chatId) return { queued: false, reason: 'no-chat' };
    const cfg = input.cfg ?? (await input.repo.getConfig());
    if (cfg.memory.saving === 'off') return { queued: false, reason: 'off' };
    const queue = await readReviewQueue(input.vaultDir);
    const trimmedUser = input.userText.trim();
    if (
      queue.jobs.some(
        (j) => j.chatId === input.chatId && j.userText.trim().slice(0, 8000) === trimmedUser.slice(0, 8000),
      )
    ) {
      return { queued: false, reason: 'duplicate' };
    }
    const since = (queue.turnsSinceReview[input.chatId] ?? 0) + 1;
    const gate = reviewGate({
      saving: cfg.memory.saving,
      userText: input.userText,
      assistantText: input.assistantText,
      turnsSinceReview: since,
    });
    if (!gate.queue) {
      queue.turnsSinceReview[input.chatId] = since;
      await writeReviewQueue(input.vaultDir, queue);
      return { queued: false, reason: gate.reason };
    }
    queue.jobs.push({
      id: newId('j'),
      chatId: input.chatId,
      userText: input.userText.slice(0, 8000),
      assistantText: input.assistantText.slice(0, 8000),
      createdAt: (input.now?.() ?? new Date()).toISOString(),
    });
    queue.turnsSinceReview[input.chatId] = 0;
    queue.lastReviewedAt[input.chatId] = (input.now?.() ?? new Date()).toISOString();
    await writeReviewQueue(input.vaultDir, queue);
    // Process after the response has been handed back; never block the chat.
    void processMemoryReviewQueue(input.repo, input.vaultDir, input).catch(() => {});
    return { queued: true, reason: gate.reason };
  } catch {
    return { queued: false, reason: 'error' };
  }
}
