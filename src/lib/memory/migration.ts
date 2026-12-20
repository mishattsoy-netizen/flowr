import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseMd } from '@/lib/vault/frontmatter';
import { BrainNodeFrontmatter } from '@/lib/vault/schemas';
import type { VaultRepo } from '@/lib/vault/repo';
import type { CreateMemoryInput } from '@/lib/vault/repo/memories';

const MARKER = '.flowr/cache/memory-migrated.json';

/**
 * One-time migration: old Brain memory nodes (`brain/main/*.md`, type: memory)
 * become first-class memories. The old brain folder is backed up first; the
 * marker makes this idempotent. Multiple brains / entity / workspace nodes are retired.
 */
export async function migrateBrainToMemories(
  repo: VaultRepo,
  vaultDir: string,
  now: Date = new Date(),
): Promise<{ migrated: number; skipped: boolean }> {
  const markerAbs = path.join(vaultDir, MARKER);
  try {
    await fs.access(markerAbs);
    return { migrated: 0, skipped: true };
  } catch {
    // first run
  }

  const brainDir = path.join(vaultDir, 'brain');
  let brainExists = false;
  try {
    brainExists = (await fs.stat(brainDir)).isDirectory();
  } catch {
    brainExists = false;
  }

  // Back up the old folder (best effort) before touching anything.
  if (brainExists) {
    try {
      const date = now.toISOString().slice(0, 10);
      const backupDir = path.join(vaultDir, '.flowr', 'backups', `brain-pre-memory-${date}`);
      await fs.mkdir(path.dirname(backupDir), { recursive: true });
      try {
        await fs.access(backupDir);
      } catch {
        await fs.cp(brainDir, backupDir, { recursive: true });
      }
    } catch {
      // backup failure must not block migration; marker is only written on success below
    }
  }

  let migrated = 0;
  const mainDir = path.join(brainDir, 'main');
  let files: string[] = [];
  try {
    files = (await fs.readdir(mainDir)).filter((f) => f.endsWith('.md') && !f.startsWith('.'));
  } catch {
    files = [];
  }
  const existingTitles = new Set((await repo.listMemories()).map((m) => m.title.toLowerCase()));
  const existingIds = new Set((await repo.listMemories()).map((m) => m.id));

  for (const file of files.sort()) {
    let raw: string;
    try {
      raw = await fs.readFile(path.join(mainDir, file), 'utf8');
    } catch {
      continue;
    }
    let node: ReturnType<typeof parseMd<import('@/lib/vault/schemas').BrainNodeFrontmatter>>;
    try {
      node = parseMd(raw, BrainNodeFrontmatter, `brain/main/${file}`);
    } catch {
      continue;
    }
    if (node.data.type !== 'memory') continue;
    const title = (node.data.label ?? '').trim().slice(0, 120);
    if (!title || existingTitles.has(title.toLowerCase())) continue;
    const input: CreateMemoryInput = {
      title,
      body: node.body,
      group: 'Other',
      tags: node.data.tag_name ? [node.data.tag_name] : [],
      priority: node.data.pinned || (node.data.priority ?? 0) >= 2 ? 'high' : 'normal',
      pinned: !!node.data.pinned,
      scope: { type: 'global', id: null },
      lifecycle: {
        temporary: !!node.data.active_until,
        active_from: node.data.active_from ?? null,
        active_until: node.data.active_until ?? null,
      },
      source: {
        created_by: node.data.created_by === 'bot' ? 'agent' : 'user',
        chat_id: null,
        note_paths: [],
      },
      links: [],
      created: node.data.created,
      updated: node.data.updated,
      ...(existingIds.has(`m_${node.data.id.slice(0, 8)}`) ? {} : { id: `m_${node.data.id.slice(0, 8)}` }),
    };
    try {
      const created = await repo.createMemory(input);
      existingTitles.add(created.title.toLowerCase());
      existingIds.add(created.id);
      migrated += 1;
    } catch {
      // duplicate/invalid old node — skip, never block startup
    }
  }
  await repo.flush();

  await fs.mkdir(path.dirname(markerAbs), { recursive: true });
  await fs.writeFile(
    markerAbs,
    JSON.stringify({ migrated, at: now.toISOString(), from: 'brain/main' }, null, 2) + '\n',
    'utf8',
  );
  return { migrated, skipped: false };
}
