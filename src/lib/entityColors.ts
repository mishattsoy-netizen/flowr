/**
 * Reserved page colours (Slice 5m.7a3). Single source for compact page icons:
 * Note #7ea6ff, Canvas #b18cff, Interactive #ffc46b — never reused for anything else.
 */
export const PAGE_ICON_COLORS = {
  note: '#7ea6ff',
  canvas: '#b18cff',
  interactive: '#ffc46b',
} as const

/** Colour for an entity's page icon (note / canvas / interactive only). */
export function pageIconColor(e?: { type?: string } | null): string | undefined {
  if (!e) return undefined
  if (e.type === 'note') return PAGE_ICON_COLORS.note
  if (e.type === 'canvas') return PAGE_ICON_COLORS.canvas
  if (e.type === 'interactive' || e.type === 'page') return PAGE_ICON_COLORS.interactive
  return undefined
}
