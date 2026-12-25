import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'

/**
 * Pre-edit snapshots for diff tabs (Slice 5m.8c): `write_file` / `edit_file` save the file's content
 * as it was BEFORE the change, so the pane's diff viewer can show what the agent changed. Snapshots
 * live in `<vault>/.flowr/cache/edits/<id>.json`, one per file path (latest edit wins), newest 60 kept.
 */

export interface EditSnapshot {
  /** Display path the snapshot was recorded under (vault-relative or absolute). */
  path: string
  /** File content before the edit ('' for a newly created file). */
  before: string
  /** ms timestamp of the edit. */
  at: number
  /** True when the edit created the file (no previous version existed). */
  created: boolean
}

const MAX_SNAPSHOTS = 60

export function editsCacheDir(vaultDir: string): string {
  return path.join(vaultDir, '.flowr', 'cache', 'edits')
}

function snapshotId(displayPath: string): string {
  return crypto.createHash('sha1').update(displayPath.replace(/\\/g, '/')).digest('hex').slice(0, 16)
}

export function editSnapshotPath(vaultDir: string, displayPath: string): string {
  return path.join(editsCacheDir(vaultDir), `${snapshotId(displayPath)}.json`)
}

/** Record the content a file had before an edit. Best effort — never throws into the tool call. */
export function saveEditSnapshot(
  vaultDir: string,
  displayPath: string,
  before: string,
  opts: { created?: boolean } = {},
): void {
  try {
    const dir = editsCacheDir(vaultDir)
    fs.mkdirSync(dir, { recursive: true })
    const rec: EditSnapshot = { path: displayPath, before, at: Date.now(), created: opts.created === true }
    fs.writeFileSync(editSnapshotPath(vaultDir, displayPath), JSON.stringify(rec), 'utf8')
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t)
    for (const old of files.slice(MAX_SNAPSHOTS)) {
      try {
        fs.rmSync(path.join(dir, old.f))
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* snapshot is best effort */
  }
}

export function readEditSnapshot(vaultDir: string, displayPath: string): EditSnapshot | null {
  try {
    const raw = fs.readFileSync(editSnapshotPath(vaultDir, displayPath), 'utf8')
    const parsed = JSON.parse(raw) as Partial<EditSnapshot>
    if (typeof parsed.before !== 'string') return null
    return {
      path: typeof parsed.path === 'string' ? parsed.path : displayPath,
      before: parsed.before,
      at: typeof parsed.at === 'number' ? parsed.at : 0,
      created: parsed.created === true,
    }
  } catch {
    return null
  }
}
