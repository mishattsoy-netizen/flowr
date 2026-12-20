import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

/**
 * Real prompt-processing progress for LM Studio (task 5.9b follow-up).
 * LM Studio's REST API does not stream progress, but its server log records
 *   [2026-12-20 18:24:11][INFO][<model>] Prompt processing progress: 40.8%
 * lines while it evaluates the prompt. We read the newest log file and return
 * the latest percentage written since the request started.
 */
const LINE_RE = /^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\]\[[A-Z]+\]\[([^\]]+)\]\s+Prompt processing progress:\s*([\d.]+)%/
const TAIL_BYTES = 64_000

async function newestLogFile(): Promise<string | null> {
  const root = path.join(os.homedir(), '.lmstudio', 'server-logs')
  const dirs = await fs.readdir(root).catch(() => [] as string[])
  let best: { file: string; mtime: number } | null = null
  for (const d of dirs) {
    const dir = path.join(root, d)
    const files = await fs.readdir(dir).catch(() => [] as string[])
    for (const f of files) {
      if (!f.endsWith('.log')) continue
      const fp = path.join(dir, f)
      const st = await fs.stat(fp).catch(() => null)
      if (st && (!best || st.mtimeMs > best.mtime)) best = { file: fp, mtime: st.mtimeMs }
    }
  }
  return best?.file ?? null
}

export async function lmStudioPromptProgress(modelId: string, sinceMs: number): Promise<number | null> {
  try {
    const file = await newestLogFile()
    if (!file) return null
    const st = await fs.stat(file)
    const start = Math.max(0, st.size - TAIL_BYTES)
    const fh = await fs.open(file, 'r')
    try {
      const buf = Buffer.alloc(st.size - start)
      await fh.read(buf, 0, buf.length, start)
      const want = modelId.trim().toLowerCase()
      const wantBase = want.split('/').pop() || want
      let pct: number | null = null
      for (const line of buf.toString('utf8').split(/\r?\n/)) {
        const m = LINE_RE.exec(line)
        if (!m) continue
        const ts = Date.parse(m[1].replace(' ', 'T'))
        if (!Number.isFinite(ts) || ts < sinceMs - 1500) continue
        const tag = m[2].trim().toLowerCase()
        const match = tag === want || tag === wantBase || tag.startsWith(want) || want.startsWith(tag)
        if (!match) continue
        const v = parseFloat(m[3])
        if (Number.isFinite(v)) pct = Math.min(100, Math.max(0, v))
      }
      return pct
    } finally {
      await fh.close()
    }
  } catch {
    return null
  }
}
