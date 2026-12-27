import { normalizeWidgetDisplay, type WidgetDisplay } from './surface'

export interface RecoveredWidget extends WidgetDisplay {
  title: string
  code: string
}

export interface RecoveredPageEdit {
  id: string
  title?: string
  edits?: Array<{ find: string; replace: string }>
  code?: string
  base_version?: string
}

const FENCE_RE = /```(?:json|JSON)?\s*\n([\s\S]*?)```/g
const XML_FENCE_RE = /```(?:xml|XML)?\s*\n([\s\S]*?)```/g
/** Pull the attribute text out of a pseudo-XML call, ignoring '>' / '/>' inside quoted attribute values. */
function extractXmlCallAttrs(text: string): string | null {
  const start = text.search(/<call:render_widget\b/i)
  if (start < 0) return null
  let i = start + '<call:render_widget'.length
  let quote = ''
  const attrStart = i
  for (; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '>' || (ch === '/' && text[i + 1] === '>')) {
      return text.slice(attrStart, i).replace(/\/\s*$/, '')
    }
  }
  return null
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function parseXmlAttrs(attrText: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([A-Za-z_][\w-]*)\s*=\s*(?:"([\s\S]*?)"|'([\s\S]*?)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(attrText))) {
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? '')
  }
  return out
}

function looksLikeWidgetCode(code: string): boolean {
  const c = code.trim()
  if (!c) return false
  if (c.length > 120_000) return false
  return /^<(?:svg[\s>]|[a-z!/])/i.test(c) || /<(?:div|script|canvas|table|section|button)\b/i.test(c)
}

function widgetFromArgs(obj: Record<string, unknown>): RecoveredWidget | null {
  const code = typeof obj.widget_code === 'string' ? obj.widget_code : ''
  if (!looksLikeWidgetCode(code)) return null
  const display = normalizeWidgetDisplay({ surface: obj.surface, width: obj.width, height: obj.height, code })
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : 'visual'
  return { title, code, ...display }
}

const WIDGET_KEYS = new Set(['title', 'widget_code', 'surface', 'width', 'height'])

/**
 * Self-heal for the "model pasted its render_widget call instead of calling the tool" failure:
 * finds fenced JSON blocks shaped like render_widget arguments ({title, widget_code, surface?}) OR
 * pseudo-XML calls (```xml <call:render_widget title="…" widget_code="…">```) in an assistant reply,
 * turns them into real widgets and removes the raw code block from the text.
 */
export function recoverPastedWidgets(text: string): { text: string; widgets: RecoveredWidget[] } {
  if (!text || !text.includes('```') || !(text.includes('widget_code') || text.includes('<call:render_widget'))) {
    return { text, widgets: [] }
  }
  const widgets: RecoveredWidget[] = []
  let out = text
  let changed = false

  // 1) Fenced JSON shaped like render_widget args.
  if (text.includes('widget_code')) {
    out = out.replace(FENCE_RE, (whole, inner: string) => {
      const raw = inner.trim()
      if (!raw.startsWith('{') || !raw.includes('widget_code')) return whole
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        return whole
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return whole
      const obj = parsed as Record<string, unknown>
      if (Object.keys(obj).some((k) => !WIDGET_KEYS.has(k))) return whole
      const w = widgetFromArgs(obj)
      if (!w) return whole
      widgets.push(w)
      changed = true
      return ''
    })
  }

  // 2) Fenced XML pseudo-tool-call: ```xml <call:render_widget title="…" widget_code="…" />
  if (out.includes('<call:render_widget')) {
    out = out.replace(XML_FENCE_RE, (whole, inner: string) => {
      if (!inner.includes('<call:render_widget')) return whole
      const attrText = extractXmlCallAttrs(inner)
      if (attrText === null) return whole
      const attrs = parseXmlAttrs(attrText)
      if (attrs.widget_code === undefined) return whole
      if (Object.keys(attrs).some((k) => !WIDGET_KEYS.has(k))) return whole
      const w = widgetFromArgs(attrs)
      if (!w) return whole
      widgets.push(w)
      changed = true
      return ''
    })
  }

  if (!changed) return { text, widgets: [] }
  const cleaned = out
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  return { text: cleaned, widgets }
}

const EDIT_KEYS = new Set(['id', 'title', 'edits', 'code', 'base_version'])

/**
 * Self-heal for a model pasting update_page arguments as a fenced JSON block instead of calling the
 * tool (seen with Gemini 3.5: ```json {"id":"p_…","edits":[{"find":…,"replace":…}]}```).
 * Returns the parsed edit request and the cleaned text; the caller applies it to the vault.
 */
export function recoverPastedPageEdit(text: string): { text: string; edit: RecoveredPageEdit | null } {
  if (!text || !text.includes('```') || !/"edits"|"base_version"/.test(text)) return { text, edit: null }
  let edit: RecoveredPageEdit | null = null
  let found = false
  const out = text.replace(FENCE_RE, (whole, inner: string) => {
    if (found) return whole
    const raw = inner.trim()
    if (!raw.startsWith('{')) return whole
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return whole
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return whole
    const obj = parsed as Record<string, unknown>
    const keys = Object.keys(obj)
    if (keys.some((k) => !EDIT_KEYS.has(k))) return whole
    if (typeof obj.id !== 'string' || !/^p_[0-9a-f]{8}$/i.test(obj.id)) return whole
    const hasEdits = Array.isArray(obj.edits) && obj.edits.length > 0
    const hasCode = typeof obj.code === 'string' && obj.code.length > 200
    if (!hasEdits && !hasCode) return whole
    const edits: Array<{ find: string; replace: string }> = []
    if (hasEdits) {
      for (const rawEdit of obj.edits as unknown[]) {
        if (!rawEdit || typeof rawEdit !== 'object') return whole
        const e = rawEdit as Record<string, unknown>
        if (typeof e.find !== 'string' || typeof e.replace !== 'string' || !e.find) return whole
        edits.push({ find: e.find, replace: e.replace })
      }
    }
    edit = {
      id: obj.id,
      ...(typeof obj.title === 'string' && obj.title.trim() ? { title: obj.title } : {}),
      ...(edits.length ? { edits } : {}),
      ...(hasCode ? { code: obj.code as string } : {}),
      ...(typeof obj.base_version === 'string' ? { base_version: obj.base_version } : {}),
    }
    found = true
    return ''
  })
  if (!edit) return { text, edit: null }
  const cleaned = out
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  return { text: cleaned, edit }
}
