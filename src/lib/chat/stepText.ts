import type { VaultRefKind } from '@/lib/agent/toolLabels'

/**
 * Step-detail tokenizer (Slice B, 2026-12-25): turns raw tool output into renderable tokens for the
 * process steps (Chat and Code skins):
 *  - Flowr-native items (notes, canvases, tasks, chats, memories, brain, skills) → pill refs;
 *  - every other file path (assets/…, generated html/pdf, absolute paths) → dimmed mono path;
 *  - model-only instructions ("Embed it in a note with ![caption](…)") are dropped.
 * Answers are unaffected — they render through ChatMarkdown, where vault files stay pills.
 */

export type StepToken =
  | { t: 'text'; text: string }
  | { t: 'ref'; kind: VaultRefKind; path?: string; title: string }
  | { t: 'path'; text: string }

export interface StepLine {
  tokens: StepToken[]
}

const NATIVE_KIND: Record<string, VaultRefKind> = {
  notes: 'note',
  canvases: 'canvas',
  tasks: 'task',
  chats: 'chat',
  memories: 'brain',
  brain: 'brain',
  skills: 'skill',
}

const REF_KINDS: VaultRefKind[] = ['note', 'task', 'canvas', 'folder', 'brain', 'workspace', 'skill', 'plugin', 'chat', 'file']

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function basename(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p
}

/** Native vault path (notes/…, canvases/…, …) → pill ref; anything else → plain path. */
function refFromPath(path: string, label?: string): StepToken {
  const clean = path.replace(/^\/+/, '')
  const top = clean.split('/')[0]?.toLowerCase() ?? ''
  const nativeKind = NATIVE_KIND[top]
  if (!nativeKind) return { t: 'path', text: clean }
  const title = (label && label.trim()) || basename(clean).replace(/\.(md|excalidraw)$/i, '')
  return { t: 'ref', kind: nativeKind, path: clean, title }
}

function isInstructionLine(line: string): boolean {
  return /^\s*embed (it|the file|this|the asset) in a note\b/i.test(line)
}

const TOKEN_RE = new RegExp(
  [
    // URLs — kept as plain text
    'https?:\\/\\/[^\\s"\'()<>]+',
    // markdown image ![alt](target)
    '!\\[[^\\]]*\\]\\(([^)\\s]+)\\)',
    // markdown link [label](target)
    '\\[([^\\]]+)\\]\\(([^)\\s]+)\\)',
    // absolute Windows path, or vault-relative / relative path with an extension
    '(?:[A-Za-z]:[\\\\/][^\\s"\'()\\[\\],;]+|(?:\\.{1,2}\\/)?(?:[A-Za-z0-9_.-]+\\/)+[A-Za-z0-9_.-]+\\.[A-Za-z0-9]{1,12})(?![A-Za-z0-9_])',
  ].join('|'),
  'g',
)

function linkToken(label: string, rawTarget: string): StepToken[] {
  const target = safeDecode(rawTarget.trim())
  if (target.startsWith('flowr:')) {
    const rest = target.slice('flowr:'.length)
    const slash = rest.indexOf('/')
    const kindRaw = (slash >= 0 ? rest.slice(0, slash) : rest).toLowerCase()
    const path = slash >= 0 ? rest.slice(slash + 1) : ''
    const kind = (REF_KINDS as string[]).includes(kindRaw) ? (kindRaw as VaultRefKind) : null
    if (kind && kind !== 'file' && kind !== 'folder' && kind !== 'workspace' && kind !== 'plugin') {
      // A link that names a native kind explicitly (flowr:note/…, flowr:canvas/…) — keep the pill.
      const native = refFromPath(path, label)
      if (native.t === 'ref') return [native]
      const title = label.trim() || basename(path).replace(/\.(md|excalidraw)$/i, '')
      return [{ t: 'ref', kind, ...(path ? { path } : {}), title }]
    }
    // flowr:file/<path> (and other file-ish refs): pill only for native vault content.
    const native = refFromPath(path, label)
    if (native.t === 'ref') return [native]
    return [{ t: 'path', text: path || label }]
  }
  if (/^(notes|canvases|tasks|chats|memories|brain|skills)\//i.test(target)) return [refFromPath(target, label)]
  if (/^https?:/i.test(target)) return [{ t: 'text', text: `${label} (${target})` }]
  // Relative/absolute file target: show the path, dimmed mono.
  return [{ t: 'text', text: `${label} ` }, { t: 'path', text: target }]
}

function tokenizeLine(rawLine: string): StepToken[] {
  // Internal jargon from tool results ("Pill: [name](flowr:file/…)") never reaches the UI.
  const line = rawLine.replace(/(^|\s)Pill:\s*/g, '$1')
  const tokens: StepToken[] = []
  let last = 0
  TOKEN_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TOKEN_RE.exec(line)) !== null) {
    if (m.index > last) tokens.push({ t: 'text', text: line.slice(last, m.index) })
    last = m.index + m[0].length
    const full = m[0]
    if (/^https?:/i.test(full)) {
      tokens.push({ t: 'text', text: full })
    } else if (full.startsWith('![')) {
      const target = safeDecode((m[1] ?? '').trim())
      const native = refFromPath(target)
      tokens.push(native.t === 'ref' ? native : { t: 'path', text: target })
    } else if (full.startsWith('[')) {
      tokens.push(...linkToken(m[2] ?? '', m[3] ?? ''))
    } else {
      // Trim trailing sentence punctuation the path regex may have swallowed.
      let text = full
      while (/[.,;:]$/.test(text)) {
        text = text.slice(0, -1)
        last -= 1
      }
      const native = refFromPath(text)
      tokens.push(native.t === 'ref' ? native : { t: 'path', text })
    }
  }
  if (last < line.length) tokens.push({ t: 'text', text: line.slice(last) })
  return tokens
}

/** Split a tool result into display lines with tokens; instruction lines are dropped. */
export function stepTextLines(raw: string): StepLine[] {
  const lines = (raw ?? '').replace(/\r\n/g, '\n').split('\n')
  const out: StepLine[] = []
  for (const line of lines) {
    if (isInstructionLine(line)) continue
    const tokens = tokenizeLine(line)
    if (tokens.every((t) => t.t === 'text' && !t.text.trim())) {
      if (line.trim()) out.push({ tokens })
      continue
    }
    out.push({ tokens })
  }
  // Trim leading/trailing blank lines.
  while (out.length && out[0].tokens.every((t) => t.t === 'text' && !t.text.trim())) out.shift()
  while (out.length && out[out.length - 1].tokens.every((t) => t.t === 'text' && !t.text.trim())) out.pop()
  return out
}
