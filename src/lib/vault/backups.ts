import { promises as fs } from 'node:fs'
import * as path from 'node:path'

/**
 * Vault backups (Slice 5d.5).
 * Pre-mutation snapshots live under `.flowr/backups/<category>/<stamp>/<original relative path>`.
 * Categories: `deleted` (before unlink), `config` (before flowr.yaml changes), `restore` (before a restore).
 */

export const BACKUPS_REL = '.flowr/backups'

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

function safeRel(rel: string): string | null {
  const norm = rel.replace(/\\/g, '/').replace(/^\.?\//, '')
  if (!norm || norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) return null
  if (norm.split('/').some((p) => p === '..' || p === '')) return null
  if (norm === '.flowr' || norm.startsWith('.flowr/')) return null
  return norm
}

/** Copy the current content of a vault file into `.flowr/backups/<category>/<stamp>/<rel>`. */
export async function backupFile(vaultDir: string, rel: string, category: 'deleted' | 'config' | 'restore' = 'deleted'): Promise<string | null> {
  const clean = safeRel(rel)
  if (!clean) return null
  const abs = path.join(vaultDir, clean)
  try {
    const stat = await fs.stat(abs)
    if (!stat.isFile()) return null
    const content = await fs.readFile(abs)
    return await backupContent(vaultDir, category, clean, content)
  } catch {
    return null
  }
}

/** Store raw content (buffer/string) as a backup; returns the vault-relative backup path. */
export async function backupContent(
  vaultDir: string,
  category: 'deleted' | 'config' | 'restore',
  relName: string,
  content: string | Buffer,
): Promise<string | null> {
  const clean = safeRel(relName)
  if (!clean) return null
  const relDir = `${BACKUPS_REL}/${category}/${stamp()}`
  const targetRel = `${relDir}/${clean}`
  try {
    await fs.mkdir(path.dirname(path.join(vaultDir, targetRel)), { recursive: true })
    await fs.writeFile(path.join(vaultDir, targetRel), content)
    return targetRel
  } catch {
    return null
  }
}

export interface BackupEntry {
  /** Vault-relative file path of the backup. */
  id: string
  category: string
  /** Original vault-relative path the backup belongs to (best effort; flat config backups use filename). */
  target: string
  bytes: number
  modifiedAt: string
}

async function walk(absDir: string, relDir: string, out: string[]): Promise<void> {
  let entries: import('node:fs').Dirent[]
  try {
    entries = await fs.readdir(absDir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const abs = path.join(absDir, e.name)
    const rel = `${relDir}/${e.name}`
    if (e.isDirectory()) await walk(abs, rel, out)
    else if (e.isFile()) out.push(rel)
  }
}

/** List backup files (newest first). */
export async function listBackups(vaultDir: string): Promise<BackupEntry[]> {
  const root = path.join(vaultDir, BACKUPS_REL)
  const files: string[] = []
  await walk(root, BACKUPS_REL, files)
  const out: BackupEntry[] = []
  for (const id of files) {
    const parts = id.split('/')
    // .flowr / backups / category / stamp / ...target
    if (parts.length < 5) continue
    const category = parts[2]
    const target = parts.slice(4).join('/')
    try {
      const st = await fs.stat(path.join(vaultDir, id))
      out.push({ id, category, target, bytes: st.size, modifiedAt: st.mtime.toISOString() })
    } catch {
      /* vanished */
    }
  }
  return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
}

/** Restore a backup file to its original target path (after snapshotting the current target). */
export async function restoreBackup(vaultDir: string, backupId: string): Promise<{ restored: string; snapshot: string | null }> {
  const parts = backupId.replace(/\\/g, '/').split('/')
  if (parts[0] !== '.flowr' || parts[1] !== 'backups' || parts.length < 5) {
    throw new Error('Invalid backup path.')
  }
  const target = parts.slice(4).join('/')
  const cleanTarget = safeRel(target)
  if (!cleanTarget) throw new Error('Backup target is outside the vault.')
  const srcAbs = path.join(vaultDir, backupId)
  const srcStat = await fs.stat(srcAbs).catch(() => null)
  if (!srcStat?.isFile()) throw new Error('Backup file not found.')
  const snapshot = await backupFile(vaultDir, cleanTarget, 'restore')
  const dstAbs = path.join(vaultDir, cleanTarget)
  await fs.mkdir(path.dirname(dstAbs), { recursive: true })
  const tmp = `${dstAbs}.restore-${Date.now()}`
  await fs.copyFile(srcAbs, tmp)
  await fs.rename(tmp, dstAbs)
  return { restored: cleanTarget, snapshot }
}
