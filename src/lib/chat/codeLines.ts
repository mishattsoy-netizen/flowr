/**
 * Code-skin line helpers (Slice 5m.8a). Pure module: turns a tool call into one technical log line
 * (verb, path/command, diffstat, output) and computes line diffstats for write/edit steps.
 * No React, no I/O — used by CodeSteps.tsx and tested directly.
 */

export interface CodeToolLike {
  name: string
  args: unknown
  state: 'running' | 'ok' | 'error'
  summary?: string
  detail?: string
}

export interface LineDiffStats {
  added: number
  removed: number
}

/** Split text into lines (a single trailing newline does not count as an extra line). */
export function splitLines(text: string): string[] {
  if (!text) return []
  const normalized = text.replace(/\r\n/g, '\n')
  const body = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized
  return body ? body.split('\n') : []
}

export function countLines(text: string): number {
  return splitLines(text).length
}

/**
 * Line-level added/removed counts between two texts: common prefix/suffix are trimmed first, then
 * an LCS over the remaining middle gives exact counts for normal edit sizes. Very large middles
 * (a whole-file rewrite) fall back to "everything replaced" so the UI never stalls.
 */
export function lineDiffStats(oldText: string, newText: string): LineDiffStats {
  const a = splitLines(oldText)
  const b = splitLines(newText)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length - 1
  let endB = b.length - 1
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--
    endB--
  }
  const midA = a.slice(start, endA + 1)
  const midB = b.slice(start, endB + 1)
  if (midA.length === 0 && midB.length === 0) return { added: 0, removed: 0 }
  if (midA.length === 0) return { added: midB.length, removed: 0 }
  if (midB.length === 0) return { added: 0, removed: midA.length }
  if (midA.length * midB.length > 250_000) return { added: midB.length, removed: midA.length }

  // LCS length on the trimmed middle.
  const cols = midB.length + 1
  let prev = new Uint16Array(cols)
  let cur = new Uint16Array(cols)
  for (let i = 1; i <= midA.length; i++) {
    for (let j = 1; j <= midB.length; j++) {
      cur[j] = midA[i - 1] === midB[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1])
    }
    const tmp = prev
    prev = cur
    cur = tmp
    cur.fill(0)
  }
  const lcs = prev[midB.length]
  return { added: midB.length - lcs, removed: midA.length - lcs }
}

export interface CodeStep {
  /** Short verb shown in a fixed column: Write · Edit · Read · List · Run · Open · Plan · Think … */
  verb: string
  /** Main text of the line (monospace path / command when `mono`). */
  subject: string
  /** True for paths, commands and URLs (rendered in mono). */
  mono: boolean
  added?: number
  removed?: number
  /** Dim trailing note (description, plan counts, kind). */
  note?: string
  /** Exit code for a settled run_command (undefined while running / not a shell step). */
  exitCode?: number | null
  /** Expandable body: command output, file content, diff preview. */
  output?: string
  /** Expandable raw arguments (pretty JSON). */
  argsText: string
}

function asArgs(args: unknown): Record<string, unknown> {
  if (args && typeof args === 'object' && !Array.isArray(args)) return args as Record<string, unknown>
  if (typeof args === 'string') {
    try {
      const parsed = JSON.parse(args) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
      /* not JSON */
    }
  }
  return {}
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function pretty(value: unknown): string {
  try {
    return JSON.stringify(value ?? {}, null, 2)
  } catch {
    return String(value)
  }
}

function baseName(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.pop() || p
}

interface ShellResult {
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  error: string | null
}

function parseShell(text: string): ShellResult | null {
  const s = (text ?? '').trim()
  if (!s.startsWith('{')) return null
  try {
    const j = JSON.parse(s) as Record<string, unknown>
    const hasShape =
      typeof j.exit_code === 'number' || j.exit_code === null || typeof j.stdout === 'string' || typeof j.error === 'string'
    if (!hasShape) return null
    return {
      exitCode: typeof j.exit_code === 'number' ? j.exit_code : null,
      stdout: typeof j.stdout === 'string' ? j.stdout : '',
      stderr: typeof j.stderr === 'string' ? j.stderr : '',
      timedOut: j.timed_out === true,
      error: typeof j.error === 'string' ? j.error : null,
    }
  } catch {
    return null
  }
}

function planCountsFromArgs(a: Record<string, unknown>): { total: number; done: number } {
  const statuses: string[] = []
  const push = (v: unknown) => {
    if (!v || typeof v !== 'object') return
    const s = (v as { status?: unknown }).status
    if (typeof s === 'string') statuses.push(s)
    const subs = (v as { substeps?: unknown }).substeps
    if (Array.isArray(subs)) for (const sub of subs) push(sub)
  }
  if (Array.isArray(a.phases)) {
    for (const ph of a.phases) {
      const steps = (ph as { steps?: unknown } | null)?.steps
      if (Array.isArray(steps)) for (const st of steps) push(st)
    }
  }
  if (Array.isArray(a.steps)) for (const st of a.steps) push(st)
  return { total: statuses.length, done: statuses.filter((s) => s === 'done' || s === 'skipped').length }
}

/** One technical log line for a tool call (code skin). */
export function describeCodeStep(tool: CodeToolLike): CodeStep {
  const a = asArgs(tool.args)
  const running = tool.state === 'running'
  const text = tool.detail ?? tool.summary ?? ''
  const argsText = pretty(tool.args)

  switch (tool.name) {
    case 'write_file': {
      const path = str(a.path)
      const content = str(a.content)
      const existed = typeof a.overwrite === 'boolean' && a.overwrite
      return {
        verb: existed ? 'Overwrite' : 'Write',
        subject: path,
        mono: true,
        added: running ? undefined : countLines(content),
        output: content,
        argsText,
      }
    }
    case 'edit_file': {
      const path = str(a.path)
      const oldText = str(a.old)
      const newText = str(a.new)
      const stats = running ? null : lineDiffStats(oldText, newText)
      const oldLines = splitLines(oldText)
      const newLines = splitLines(newText)
      const preview = [
        ...oldLines.map((l) => `- ${l}`),
        ...newLines.map((l) => `+ ${l}`),
      ].join('\n')
      return {
        verb: 'Edit',
        subject: path,
        mono: true,
        ...(stats ? { added: stats.added, removed: stats.removed } : {}),
        output: preview,
        argsText,
      }
    }
    case 'read_file':
      return { verb: 'Read', subject: str(a.path), mono: true, output: text || undefined, argsText }
    case 'list_files':
      return { verb: 'List', subject: str(a.path) || '.', mono: true, output: text || undefined, argsText }
    case 'export_document': {
      const fmt = str(a.format).toUpperCase()
      return {
        verb: 'Export',
        subject: str(a.out),
        mono: true,
        note: fmt || undefined,
        output: text || undefined,
        argsText,
      }
    }
    case 'open_in_split': {
      const target = str(a.path) || str(a.name) || str(a.title) || str(a.url)
      return {
        verb: 'Open',
        subject: target || str(a.kind),
        mono: true,
        note: str(a.kind) ? `${str(a.kind)}${a.keep === true ? ' · tab' : ''}` : undefined,
        argsText,
      }
    }
    case 'close_split':
      return { verb: 'Split', subject: 'close', mono: false, argsText }
    case 'set_split':
      return { verb: 'Split', subject: str(a.mode), mono: false, argsText }
    case 'run_command': {
      const command = str(a.command).replace(/\s+/g, ' ').trim()
      const shell = running ? null : parseShell(text)
      const output = shell
        ? [shell.error ? `error: ${shell.error}` : '', shell.stdout, shell.stderr].filter((s) => s && s.trim()).join('\n')
        : text
      return {
        verb: 'Run',
        subject: command,
        mono: true,
        note: str(a.description) || (a.background === true ? 'background' : undefined),
        ...(shell ? { exitCode: shell.timedOut ? null : shell.exitCode } : {}),
        output: output || undefined,
        argsText,
      }
    }
    case 'update_plan': {
      const c = planCountsFromArgs(a)
      return {
        verb: 'Plan',
        subject: c.total ? `${c.total} item${c.total === 1 ? '' : 's'}` : 'updated',
        mono: false,
        note: c.total ? `${c.done}/${c.total} done` : undefined,
        argsText,
      }
    }
    case 'list_processes':
      return { verb: 'Jobs', subject: 'list', mono: false, output: text || undefined, argsText }
    case 'stop_process':
      return { verb: 'Jobs', subject: str(a.id) || 'stop', mono: true, output: text || undefined, argsText }
    default: {
      const hint =
        str(a.path) || str(a.title) || str(a.name) || str(a.query) || str(a.command) || baseName(str(a.path))
      return {
        verb: tool.name.replace(/^web_/, '').replace(/_/g, ' '),
        subject: hint,
        mono: !!(str(a.path) || str(a.command)),
        note: tool.state === 'error' ? 'failed' : undefined,
        output: text || undefined,
        argsText,
      }
    }
  }
}

/** First non-empty reasoning line as a plain heading (markdown emphasis stripped). */
function firstPlainLine(text: string): string {
  const line = (text || '').split(/\r?\n/).find((l) => l.trim().length > 0) ?? ''
  return line
    .trim()
    .replace(/^[#>\s]+/, '')
    .replace(/\*\*|__|`/g, '')
    .trim()
}

/** Reasoning row for the code skin. */
export function describeReasoningStep(text: string): CodeStep {
  const firstLine = firstPlainLine(text)
  const lines = countLines(text || '')
  return {
    verb: 'Think',
    subject: firstLine,
    mono: false,
    note: lines > 1 ? `${lines} lines` : undefined,
    output: text || undefined,
    argsText: '',
  }
}
