import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  MemoryActivityEntry,
  MemoryPendingFile,
  MemoryProposal,
  SkillProposal,
} from './types';
import type { VaultRepo } from '@/lib/vault/repo';
import { appendActivity } from './activity';
import { MEMORY_CACHE_DIR, MEMORY_LOG_REL, MEMORY_PENDING_REL, MEMORY_QUEUE_REL } from './store-paths';

export { MEMORY_CACHE_DIR, MEMORY_LOG_REL, MEMORY_PENDING_REL, MEMORY_QUEUE_REL };

export async function readJsonFile<T>(vaultDir: string, rel: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(path.join(vaultDir, rel), 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// Writes to the same JSON path are serialized, so concurrent memory/pending mutations cannot
// interleave and Windows rename-over-existing can't hit EPERM from a same-process race.
const writeQueues = new Map<string, Promise<void>>();

export function writeJsonFile(vaultDir: string, rel: string, value: unknown): Promise<void> {
  const abs = path.join(vaultDir, rel);
  const run = async () => {
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await fs.writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(tmp, abs);
        return;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
        if (!retryable || attempt >= 5) {
          await fs.unlink(tmp).catch(() => {});
          throw e;
        }
        await new Promise((resolve) => setTimeout(resolve, 20 * 2 ** attempt));
      }
    }
  };
  const tail = (writeQueues.get(abs) ?? Promise.resolve()).catch(() => {}).then(run);
  writeQueues.set(abs, tail);
  void tail.finally(() => {
    if (writeQueues.get(abs) === tail) writeQueues.delete(abs);
  }).catch(() => {});
  return tail;
}

export async function readPending(vaultDir: string): Promise<MemoryPendingFile> {
  const raw = await readJsonFile<MemoryPendingFile>(vaultDir, MEMORY_PENDING_REL, { proposals: [] });
  return {
    proposals: Array.isArray(raw?.proposals) ? raw.proposals : [],
    skills: Array.isArray(raw?.skills) ? raw.skills : [],
  };
}

export async function writePending(vaultDir: string, file: MemoryPendingFile): Promise<void> {
  await writeJsonFile(vaultDir, MEMORY_PENDING_REL, {
    proposals: file.proposals.slice(0, 200),
    skills: (file.skills ?? []).slice(0, 20),
  });
}

/** Queue skill proposals for approval (always Pending, never applied silently). Dedupes by name. */
export async function addPendingSkills(vaultDir: string, skills: SkillProposal[]): Promise<SkillProposal[]> {
  if (!skills.length) return [];
  const file = await readPending(vaultDir);
  const existing = file.skills ?? [];
  const names = new Set(existing.map((s) => s.name.toLowerCase()));
  const added: SkillProposal[] = [];
  for (const s of skills) {
    const key = s.name.toLowerCase();
    if (names.has(key)) continue;
    names.add(key);
    existing.push(s);
    added.push(s);
  }
  if (added.length) {
    file.skills = existing;
    await writePending(vaultDir, file);
  }
  return added;
}

export async function removePendingSkill(vaultDir: string, id: string): Promise<SkillProposal | null> {
  const file = await readPending(vaultDir);
  const skills = file.skills ?? [];
  const found = skills.find((s) => s.id === id) ?? null;
  if (!found) return null;
  file.skills = skills.filter((s) => s.id !== id);
  await writePending(vaultDir, file);
  return found;
}

export async function updatePendingSkill(
  vaultDir: string,
  id: string,
  patch: Partial<Pick<SkillProposal, 'name' | 'description' | 'body' | 'reason'>>,
): Promise<SkillProposal | null> {
  const file = await readPending(vaultDir);
  const skills = file.skills ?? [];
  const idx = skills.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const next = { ...skills[idx], ...patch, id };
  skills[idx] = next;
  file.skills = skills;
  await writePending(vaultDir, file);
  return next;
}

export async function addPendingProposals(vaultDir: string, proposals: MemoryProposal[]): Promise<MemoryProposal[]> {
  if (!proposals.length) return [];
  const file = await readPending(vaultDir);
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const keyOf = (p: MemoryProposal) =>
    `${p.op}:${p.target_id ?? ''}:${norm(p.title)}:${norm(p.body).slice(0, 120)}`;
  const existingKeys = new Set(file.proposals.map(keyOf));
  const existingTitles = new Set(file.proposals.map((p) => norm(p.title)));
  const added: MemoryProposal[] = [];
  for (const p of proposals) {
    const key = keyOf(p);
    if (existingKeys.has(key)) continue;
    if (p.op === 'create' && existingTitles.has(norm(p.title))) continue;
    existingKeys.add(key);
    existingTitles.add(norm(p.title));
    file.proposals.push(p);
    added.push(p);
  }
  await writePending(vaultDir, file);
  return added;
}

export async function removePendingProposal(vaultDir: string, id: string): Promise<MemoryProposal | null> {
  const file = await readPending(vaultDir);
  const found = file.proposals.find((p) => p.id === id) ?? null;
  if (!found) return null;
  file.proposals = file.proposals.filter((p) => p.id !== id);
  await writePending(vaultDir, file);
  return found;
}

export async function updatePendingProposal(
  vaultDir: string,
  id: string,
  patch: Partial<MemoryProposal>,
): Promise<MemoryProposal | null> {
  const file = await readPending(vaultDir);
  const idx = file.proposals.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  const next = { ...file.proposals[idx], ...patch, id };
  file.proposals[idx] = next;
  await writePending(vaultDir, file);
  return next;
}

export async function readActivity(vaultDir: string, limit = 60): Promise<MemoryActivityEntry[]> {
  try {
    const raw = await fs.readFile(path.join(vaultDir, MEMORY_LOG_REL), 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    const out: MemoryActivityEntry[] = [];
    for (const line of lines.slice(-Math.max(limit, 1))) {
      try {
        const v = JSON.parse(line) as MemoryActivityEntry;
        if (v && typeof v.title === 'string') out.push(v);
      } catch {
        // skip malformed log line
      }
    }
    return out.reverse();
  } catch {
    return [];
  }
}

export async function expireMemories(
  repo: VaultRepo,
  vaultDir: string,
  now: Date = new Date(),
): Promise<number> {
  const nowMs = now.getTime();
  let expired = 0;
  for (const m of await repo.listMemories()) {
    if (m.status !== 'active' || !m.lifecycle?.temporary || !m.lifecycle.active_until) continue;
    const until = Date.parse(m.lifecycle.active_until);
    if (!Number.isFinite(until) || until > nowMs) continue;
    try {
      await repo.updateMemory(m.id, { status: 'archived' });
      await appendActivity(vaultDir, {
        action: 'expired',
        title: m.title,
        memory_id: m.id,
        detail: 'Temporary memory expired and was archived.',
      });
      expired += 1;
    } catch {
      // keep other memories working
    }
  }
  return expired;
}
