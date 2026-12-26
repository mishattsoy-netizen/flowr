import * as fs from 'node:fs'
import * as path from 'node:path'
import type { UsageRecord } from '@/lib/usage'

/** Durable per-turn token ledger at `<vault>/.flowr/state/usage.jsonl`. */

export function usageFilePath(vaultDir: string): string {
  return path.join(path.resolve(vaultDir), '.flowr', 'state', 'usage.jsonl')
}

export function appendUsage(vaultDir: string, record: UsageRecord): void {
  const file = usageFilePath(vaultDir)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8')
}

export function readUsage(vaultDir: string): UsageRecord[] {
  let raw: string
  try {
    raw = fs.readFileSync(usageFilePath(vaultDir), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
  const out: UsageRecord[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const j = JSON.parse(line) as Partial<UsageRecord>
      if (!j || typeof j !== 'object' || Array.isArray(j)) continue
      const promptTokens = Number(j.promptTokens)
      const completionTokens = Number(j.completionTokens)
      const at = Number(j.at)
      if (!Number.isFinite(promptTokens) || !Number.isFinite(completionTokens) || !Number.isFinite(at)) continue
      if (promptTokens < 0 || completionTokens < 0) continue
      out.push({
        at,
        provider: typeof j.provider === 'string' ? j.provider : 'unknown',
        model: typeof j.model === 'string' ? j.model : '',
        ...(typeof j.modelLabel === 'string' ? { modelLabel: j.modelLabel } : {}),
        promptTokens,
        completionTokens,
        ...(Number.isFinite(Number(j.requests)) ? { requests: Number(j.requests) } : {}),
        ...(Number.isFinite(Number(j.durationMs)) ? { durationMs: Number(j.durationMs) } : {}),
        ...(typeof j.chatId === 'string' || j.chatId === null ? { chatId: j.chatId } : {}),
      })
    } catch {
      // Skip a truncated/corrupt line instead of losing the whole ledger.
    }
  }
  return out
}

/**
 * Reset the usage history: move the ledger aside into `.flowr/state/backups/usage-<stamp>.jsonl`
 * (recoverable) so a fresh ledger starts. Returns how many records were moved.
 */
export function resetUsage(vaultDir: string): { cleared: number; backup: string | null } {
  const file = usageFilePath(vaultDir)
  let raw: string
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { cleared: 0, backup: null }
    throw err
  }
  const cleared = raw.split(/\r?\n/).filter((l) => l.trim().length > 0).length
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(path.resolve(vaultDir), '.flowr', 'state', 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backup = path.join(backupDir, `usage-${stamp}.jsonl`);
  try {
    fs.renameSync(file, backup)
  } catch {
    fs.writeFileSync(backup, raw, 'utf8')
    fs.rmSync(file, { force: true })
  }
  return { cleared, backup }
}
