import { normalizeWidgetDisplay, type WidgetDisplay } from './surface'

export interface RecoveredWidget extends WidgetDisplay {
  title: string
  code: string
}

const FENCE_RE = /```(?:json|JSON)?\s*\n([\s\S]*?)```/g

function looksLikeWidgetCode(code: string): boolean {
  const c = code.trim()
  if (!c) return false
  if (c.length > 120_000) return false
  return /^<(?:svg[\s>]|[a-z!/])/i.test(c) || /<(?:div|script|canvas|table|section|button)\b/i.test(c)
}

/**
 * Self-heal for the "model pasted its render_widget JSON instead of calling the tool" failure:
 * finds fenced JSON blocks shaped like render_widget arguments ({title, widget_code, surface?}) in
 * an assistant reply, turns them into real widgets and removes the raw code block from the text.
 */
export function recoverPastedWidgets(text: string): { text: string; widgets: RecoveredWidget[] } {
  if (!text || !text.includes('widget_code') || !text.includes('```')) return { text, widgets: [] }
  const widgets: RecoveredWidget[] = []
  let out = text
  let changed = false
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
    const code = typeof obj.widget_code === 'string' ? obj.widget_code : ''
    if (!looksLikeWidgetCode(code)) return whole
    // Only recover objects that look like render_widget arguments (not some unrelated JSON payload).
    const allowed = new Set(['title', 'widget_code', 'surface', 'width', 'height'])
    const keys = Object.keys(obj)
    if (keys.some((k) => !allowed.has(k))) return whole
    const display = normalizeWidgetDisplay({ surface: obj.surface, width: obj.width, height: obj.height, code })
    const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : 'visual'
    widgets.push({ title, code, ...display })
    changed = true
    return ''
  })
  if (!changed) return { text, widgets: [] }
  const cleaned = out
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  return { text: cleaned, widgets }
}
