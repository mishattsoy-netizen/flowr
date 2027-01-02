/**
 * Raw tool-call markup guard.
 *
 * Some providers (notably DeepSeek) can emit their native tool-call syntax as
 * plain assistant text instead of structured tool_calls — especially on a
 * forced no-tools final hop. That markup must never reach the user or the
 * persisted transcript. This module detects/strips those blocks and provides
 * an incremental stream filter so live text deltas stay clean too.
 *
 * Covered provider formats: DeepSeek DSML, Anthropic (antml:invoke / <invoke name=
 * / <parameter name=), OpenAI-style <|tool_call|>/<|python_tag|> and harmony
 * special tokens (<|channel|>), Gemini ```tool_code + default_api. calls,
 * Llama <function=…>, Hermes/Qwen <tool_call>, Mistral [TOOL_CALLS].
 */

const MARKERS: RegExp[] = [
  // DeepSeek DSML
  /<\uFF5CDSML\uFF5C/i,
  /<\uFF5C[^>\n]{1,40}\uFF5C/i,
  /<\|DSML\|/i,
  // Generic tool-call tags: DeepSeek/OpenAI-style <|tool_call|>, Llama <function=…>,
  // Hermes/Qwen <tool_call>, Mistral [TOOL_CALLS]
  /<\|tool_calls?\|/i,
  /<function\s*=\s*[^>\n]+>/i,
  /<tool_call>/i,
  /<tool_calls>/i,
  /\[TOOL_CALLS\]/i,
  // Anthropic (Claude): <antml:invoke name="read_file"> / <invoke name="…"> / <parameter name="…">
  /<\s*antml:(?:invoke|function_calls|parameter)\b[^>\n]*>/i,
  /<\s*invoke\s+name\s*=\s*["'][^>\n]*>/i,
  /<\s*function_calls\s*>/i,
  /<\s*parameter\s+name\s*=\s*["'][^>\n]*>/i,
  // Gemini: ```tool_code block calling default_api.<tool>(…)
  /```\s*tool_code\b/i,
  /\bdefault_api\.[A-Za-z_][A-Za-z0-9_]*\s*\(/,
  // OpenAI (gpt-oss harmony) and any other <|special_token|> leaking into prose
  /<\|[A-Za-z_][A-Za-z0-9_]*\|>/,
]

const CLOSERS: RegExp[] = [
  /<\/\uFF5CDSML\uFF5C[^>]*>/i,
  /<\/function>/i,
  /<\/tool_call>/i,
  /<\/tool_calls>/i,
  /<\/\uFF5C[^>\n]{1,40}\uFF5C>/i,
  /<\/(?:antml:)?(?:invoke|function_calls|parameter)>/i,
  /<\/function_calls>/i,
  /```/,
  /<\|(?:end|return)\|>/i,
]

/** Close/open tags a nested block leaves behind once the block itself is stripped. */
const ORPHAN_TAG = /<\/?(?:antml:)?(?:invoke|function_calls|parameter)>/gi

function findMarker(text: string, from = 0): { index: number; marker: string } | null {
  let best: { index: number; marker: string } | null = null
  for (const re of MARKERS) {
    const rest = text.slice(from)
    const m = re.exec(rest)
    if (!m || m.index === undefined) continue
    const index = from + m.index
    if (!best || index < best.index) best = { index, marker: m[0] }
  }
  return best
}

export interface ToolMarkupCheck {
  clean: string
  leaked: boolean
}

/** True when assistant text contains native tool-call markup. */
export function containsToolMarkup(text: string | null | undefined): boolean {
  if (!text) return false
  return findMarker(text) !== null
}

/**
 * Remove native tool-call blocks from assistant text. Text outside the
 * markup is preserved; an unclosed block swallows only to the end of the
 * markup block (or the end of the string).
 */
export function stripToolMarkup(text: string | null | undefined): ToolMarkupCheck {
  if (!text) return { clean: '', leaked: false }
  if (!containsToolMarkup(text)) return { clean: text, leaked: false }
  let out = ''
  let rest = text
  let leaked = false
  for (;;) {
    const hit = findMarker(rest)
    if (!hit) {
      out += rest
      break
    }
    leaked = true
    out += rest.slice(0, hit.index)
    const after = rest.slice(hit.index + hit.marker.length)
    let closeAt = -1
    let closeLen = 0
    for (const re of CLOSERS) {
      const m = re.exec(after)
      if (m && m.index !== undefined && (closeAt === -1 || m.index < closeAt)) {
        closeAt = m.index
        closeLen = m[0].length
      }
    }
    if (closeAt === -1) {
      // DSML blocks normally extend to the end of the emitted message.
      rest = ''
      break
    }
    rest = after.slice(closeAt + closeLen)
  }
  // Orphan close tags from nested provider blocks (e.g. </antml:invoke>) stay behind.
  const clean = out
    .replace(ORPHAN_TAG, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  return { clean, leaked }
}

/**
 * Incremental filter for streamed text deltas. Holds back a small suffix that
 * may be the start of a tool-call marker; once a marker is seen, suppresses
 * the markup block until its closer (or the end of the reply).
 */
export class MarkupStreamFilter {
  private buf = ''
  private suppressing = false
  private leakedFlag = false

  get leaked(): boolean {
    return this.leakedFlag
  }

  feed(delta: string): string {
    if (!delta) return ''
    this.buf += delta
    let out = ''
    for (;;) {
      if (this.suppressing) {
        let closeAt = -1
        let closeLen = 0
        for (const re of CLOSERS) {
          const m = re.exec(this.buf)
          if (m && m.index !== undefined && (closeAt === -1 || m.index < closeAt)) {
            closeAt = m.index
            closeLen = m[0].length
          }
        }
        if (closeAt === -1) {
          this.buf = ''
          return out
        }
        this.buf = this.buf.slice(closeAt + closeLen)
        this.suppressing = false
        continue
      }
      const hit = findMarker(this.buf)
      if (hit) {
        out += this.buf.slice(0, hit.index)
        this.buf = this.buf.slice(hit.index + hit.marker.length)
        this.leakedFlag = true
        this.suppressing = true
        continue
      }
      // A marker may begin at the very end of the buffer — hold it for the next chunk.
      let hold = 0
      for (let k = 1; k <= Math.min(this.buf.length, 24); k++) {
        const suffix = this.buf.slice(-k)
        // Word-leading prefixes (e.g. "default_api.") only hold once two characters are seen,
        // so ordinary prose ending in one letter is released right away.
        if (k === 1 && /[A-Za-z0-9]/.test(suffix)) continue
        if (MARKER_PREFIXES.some((p) => p.startsWith(suffix) || suffix.startsWith(p))) {
          hold = Math.max(hold, k)
        }
      }
      if (this.buf.endsWith('<')) hold = Math.max(hold, 1)
      const safeLen = Math.max(0, this.buf.length - hold)
      out += this.buf.slice(0, safeLen)
      this.buf = this.buf.slice(safeLen)
      return out
    }
  }

  flush(): string {
    if (this.suppressing) {
      this.buf = ''
      return ''
    }
    const rest = this.buf
    this.buf = ''
    return rest
  }
}

const MARKER_PREFIXES = [
  '<\uFF5CDSML\uFF5C',
  '<\uFF5C',
  '<|DSML|',
  '<|tool_call',
  '<|',
  '<function=',
  '<function ',
  '<tool_call>',
  '<tool_calls>',
  '[TOOL_CALLS]',
  '<antml:',
  '<invoke name=',
  '<invoke ',
  '<function_calls>',
  '<parameter name=',
  '<parameter ',
  '```tool_code',
  'default_api.',
]

export interface StopSummaryInput {
  steps: number
  maxHops: number
  /** Plain-language list of unfinished plan steps, when a plan exists. */
  openPlan?: string | null
  reason?: 'budget' | 'markup' | 'empty'
}

/** User-facing final message when the loop stops without a usable answer. */
export function buildStopSummary({ steps, maxHops, openPlan, reason = 'budget' }: StopSummaryInput): string {
  const limit = maxHops > 0 ? ` (${steps}/${maxHops} steps)` : ''
  const why =
    reason === 'markup'
      ? `I stopped at the step limit${limit} because the model produced invalid tool markup instead of a reply.`
      : reason === 'empty'
        ? `I stopped after ${steps} steps without a final answer.`
        : `I stopped before finishing${limit}.`
  const open = openPlan?.trim()
  if (reason === 'empty') return `${why}${open ? ` Still open: ${open}.` : ''}`
  return `${why}${open ? ` Still open: ${open}.` : ''} Send “continue” or narrow the task.`
}
