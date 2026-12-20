import { promises as fs } from 'node:fs';
import path from 'node:path';
import { newId } from '@/lib/vault/schemas';
import type { MemoryActivityEntry } from './types';
import { MEMORY_LOG_REL } from './store-paths';

export async function appendActivity(
  vaultDir: string,
  entry: Omit<MemoryActivityEntry, 'id' | 'at'> & { at?: string },
): Promise<MemoryActivityEntry> {
  const full: MemoryActivityEntry = {
    id: newId('a'),
    at: entry.at ?? new Date().toISOString(),
    ...entry,
  };
  try {
    const abs = path.join(vaultDir, MEMORY_LOG_REL);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.appendFile(abs, JSON.stringify(full) + '\n', 'utf8');
  } catch {
    // activity logging must never break memory writes
  }
  return full;
}
