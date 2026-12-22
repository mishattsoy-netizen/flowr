/**
 * Streaming markdown smoothing.
 *
 * A slow local model reaches the UI token by token, so half-written markdown like
 * `**word` or `` `code `` used to flash its raw delimiters until the closing token arrived.
 * While a reply is streaming we optimistically close open inline/fenced delimiters (and hide a
 * bare opening marker that has no content yet), so formatting applies immediately and the user
 * never sees raw `**` / backticks. Once streaming finishes, the exact model text renders as-is.
 */

type Frame = { marker: string; kind: 'strong' | 'em' | 'strike' | 'code'; index: number }

const DELIMS: Array<{ marker: string; kind: Frame['kind'] }> = [
  { marker: '***', kind: 'strong' },
  { marker: '___', kind: 'strong' },
  { marker: '**', kind: 'strong' },
  { marker: '__', kind: 'strong' },
  { marker: '~~', kind: 'strike' },
  { marker: '`', kind: 'code' },
  { marker: '*', kind: 'em' },
  { marker: '_', kind: 'em' },
]

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z0-9]/.test(ch)
}

/**
 * A half-streamed markdown link/pill (e.g. `[Water the plants](flowr:task/Water the plants` or
 * `[news](https://example.com/a`) otherwise flashes raw brackets and the full URL/path until the
 * closing `)` arrives. Optimistically close the target, or show just the label while it is still
 * being typed. Complete links (ending with `)`) are left untouched.
 */
function isRawLinkText(s: string): boolean {
  const t = s.trim()
  return (
    /^https?:\/\//i.test(t) ||
    /^www\./i.test(t) ||
    /^(?:flowr:)?(?:notes|canvases|brain|tasks|chats)\//i.test(t)
  )
}

function hasLinkTargetPrefix(target: string): boolean {
  return /^(?:https?:\/\/|mailto:|www\.|flowr:|notes\/|canvases\/|brain\/|tasks\/|chats\/)/i.test(target)
}

function closeTrailingLinks(text: string): string {
  const trailingMatch = /\s*$/.exec(text)
  const trailing = trailingMatch ? trailingMatch[0] : ''
  const body = trailing ? text.slice(0, text.length - trailing.length) : text
  if (!body) return text
  const openIdx = body.lastIndexOf('[')
  if (openIdx < 0) return text
  const before = body.slice(0, openIdx)
  // Don't touch brackets inside an open inline code span.
  if (((before.match(/`/g) || []).length % 2) === 1) return text
  const closeLabel = body.indexOf('](', openIdx)
  if (closeLabel >= 0) {
    const label = body.slice(openIdx + 1, closeLabel)
    const target = body.slice(closeLabel + 2)
    if (label && !label.includes('\n') && !label.includes(']') && !target.includes(')') && !target.includes('\n')) {
      if (target.length === 0) {
        // Waiting for the first target character: don't flash a raw path as plain text.
        return isRawLinkText(label) ? before + trailing : before + label + trailing
      }
      // Path-like labels must not flash as a full raw link while the target scheme is still streaming.
      if (isRawLinkText(label) && !hasLinkTargetPrefix(target)) return before + trailing
      return `${body})${trailing}`
    }
    return text
  }
  const rest = body.slice(openIdx + 1)
  if (!rest.includes('\n') && (openIdx === 0 || /[\s(]/.test(body[openIdx - 1]))) {
    // Label still streaming (no closing `]`) or just closed `]` waiting for `(`.
    const closing = rest.indexOf(']')
    const bare = closing < 0
    const label = bare ? rest : rest.slice(0, closing)
    const afterClose = bare ? '' : rest.slice(closing + 1)
    if ((bare || afterClose === '') && !label.includes('[')) {
      return isRawLinkText(label) ? before + trailing : before + label + trailing
    }
  }
  return text
}

/** Optimistically close inline markdown delimiters in one non-fenced chunk. */
function closeInline(text: string): string {
  if (!text) return text
  let out = ''
  const stack: Frame[] = []
  let i = 0

  while (i < text.length) {
    // A line of 3+ asterisks/underscores is a thematic break, never emphasis (prevents `*** ` → `*****`).
    if (i === 0 || text[i - 1] === '\n') {
      const hr = /^[ \t]*(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})(?=\n|$)/.exec(text.slice(i))
      if (hr) {
        out += hr[0]
        i += hr[0].length
        continue
      }
    }
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      out += ch + text[i + 1]
      i += 2
      continue
    }
    // Inside an open inline code span only the closing backtick matters; everything else is literal.
    if (stack.length > 0 && stack[stack.length - 1].kind === 'code') {
      const closeAt = text.indexOf('`', i)
      if (closeAt < 0) {
        out += text.slice(i)
        i = text.length
        break
      }
      out += text.slice(i, closeAt + 1)
      stack.pop()
      i = closeAt + 1
      continue
    }

    let matched: { marker: string; kind: Frame['kind'] } | null = null
    for (const d of DELIMS) {
      if (text.startsWith(d.marker, i)) {
        matched = d
        break
      }
    }
    if (!matched) {
      out += ch
      i += 1
      continue
    }

    const prev = i > 0 ? text[i - 1] : undefined
    const next = text[i + matched.marker.length]
    const top = stack[stack.length - 1]
    const isClosing = !!top && top.marker === matched.marker

    if (!isClosing) {
      // Underscores inside words (snake_case) are not emphasis.
      if (matched.marker.includes('_') && isWordChar(prev) && (isWordChar(next) || next === undefined)) {
        out += ch
        i += 1
        continue
      }
      // A single `* ` at line start is a list bullet, not emphasis.
      if (matched.marker === '*' && (prev === undefined || prev === '\n') && (next === ' ' || next === '\t')) {
        out += ch
        i += 1
        continue
      }
      // Opening delimiter immediately followed by whitespace is not valid emphasis; leave it literal.
      if (next === ' ' || next === '\t' || next === '\n') {
        out += matched.marker
        i += matched.marker.length
        continue
      }
    }

    if (isClosing) {
      stack.pop()
      out += matched.marker
    } else {
      stack.push({ marker: matched.marker, kind: matched.kind, index: out.length })
      out += matched.marker
    }
    i += matched.marker.length
  }

  const outWithLinks = closeTrailingLinks(out)
  if (stack.length === 0) return outWithLinks

  // Closing delimiters can't be preceded by whitespace in Markdown; move trailing spaces after them.
  const trailingMatch = /\s*$/.exec(outWithLinks)
  const trailing = trailingMatch ? trailingMatch[0] : ''
  const linkBody = trailing ? outWithLinks.slice(0, outWithLinks.length - trailing.length) : outWithLinks

  const removals: Array<{ start: number; end: number }> = []
  let closers = ''
  for (let k = stack.length - 1; k >= 0; k--) {
    const frame = stack[k]
    // Content owned by this frame after the opening marker, ignoring markers of deeper frames.
    let content = out.slice(frame.index + frame.marker.length)
    for (const r of removals) {
      // ranges are absolute offsets in `out`; adjust relative slice if inside this frame's span
      if (r.start >= frame.index + frame.marker.length) {
        const relStart = r.start - (frame.index + frame.marker.length)
        const relEnd = r.end - (frame.index + frame.marker.length)
        content = content.slice(0, relStart) + content.slice(relEnd)
      }
    }
    if (content.trim().length > 0) {
      closers += frame.marker
    } else {
      removals.push({ start: frame.index, end: frame.index + frame.marker.length })
    }
  }

  // Remove bare opening markers that have no content yet (from the end so earlier offsets stay valid).
  removals.sort((a, b) => b.start - a.start)
  let body = linkBody
  for (const r of removals) {
    body = body.slice(0, r.start) + body.slice(r.end)
  }
  return closers ? body.replace(/\s+$/, '') + closers + trailing : body + trailing
}

export function prepareStreamingMarkdown(input: string): string {
  if (!input) return input
  const lines = input.split('\n')
  let out = ''
  let inline = ''
  let fence: { char: string; len: number; openOutStart: number; afterOpenStart: number } | null = null

  const flushInline = () => {
    if (inline) {
      out += closeInline(inline)
      inline = ''
    }
  }

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]
    const term = idx < lines.length - 1 ? '\n' : ''
    if (!fence) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)
      if (open) {
        flushInline()
        const openOutStart = out.length
        out += line + term
        fence = { char: open[1][0], len: open[1].length, openOutStart, afterOpenStart: out.length }
        continue
      }
      inline += line + term
    } else {
      const closeRe = new RegExp(`^ {0,3}${fence.char}{${fence.len},}\\s*$`)
      if (closeRe.test(line)) {
        out += line + term
        fence = null
      } else {
        out += line + term
      }
    }
  }
  flushInline()

  if (fence) {
    const bodyAfter = out.slice(fence.afterOpenStart)
    if (bodyAfter.trim() === '') {
      // Bare opening fence (```ts) just arrived — wait for the first line of code instead of showing an empty box.
      out = out.slice(0, fence.openOutStart)
    } else {
      if (!out.endsWith('\n')) out += '\n'
      out += fence.char.repeat(fence.len)
    }
  }
  return out
}
