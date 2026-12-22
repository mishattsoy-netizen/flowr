import { formatBytes, type AttachmentMeta } from './types'

function clip(s: string, max: number): string {
  const clean = s.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/** Preserve line breaks for transcribed OCR / list-like visual data. */
function clipLines(s: string, max: number): string {
  const clean = s
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/**
 * Compact context manifest lines for attachments so older/compacted turns can still recall what was
 * attached and call read_attachment/attach_asset by id. Format:
 *   [a1: screenshot.png, image, 1200×800, "caption…", id=ab12…]
 */
export function attachmentManifestLines(metas: AttachmentMeta[], startIndex = 1): string[] {
  return metas.map((att, i) => {
    const bits: string[] = [att.kind]
    if (att.width && att.height) bits.push(`${att.width}×${att.height}`)
    if (att.pages) bits.push(`${att.pages} pages`)
    bits.push(formatBytes(att.size))
    if (att.chars) bits.push(`${att.chars} chars`)
    if (att.truncated) bits.push('text truncated')
    const summary = att.twin?.summary || att.caption
    if (summary) bits.push(`"${clip(summary, 180)}"`)
    else if (att.preview && (att.kind === 'text' || att.kind === 'pdf')) bits.push(`"${clip(att.preview, 120)}"`)
    if (att.twin?.ocrText) bits.push('has_text')
    if (att.twin?.visualData) bits.push('has_visual_data')
    if (att.notice) bits.push(clip(att.notice, 120))
    if (att.error) bits.push(`error: ${clip(att.error, 120)}`)
    return `[a${startIndex + i}: ${att.name}, ${bits.join(', ')}, id=${att.id}]`
  })
}

export function attachmentManifestBlock(metas: AttachmentMeta[], startIndex = 1): string {
  if (!metas.length) return ''
  return `[Attachment manifest]\n${attachmentManifestLines(metas, startIndex).join('\n')}`
}

/** Full structured image twin for recall by non-vision models and older/compacted turns. */
export function attachmentTwinBlock(att: AttachmentMeta): string {
  const t = att.twin
  if (!t) return ''
  const parts: string[] = [`[Attachment twin: ${att.name}${att.width && att.height ? `, ${att.width}×${att.height}` : ''}, id=${att.id}]`]
  if (t.summary) parts.push(`Summary: ${clip(t.summary, 300)}`)
  if (t.description) parts.push(`Description: ${clip(t.description, 2200)}`)
  if (t.ocrText && t.ocrText.trim()) parts.push(`Visible text (transcribed):\n${clipLines(t.ocrText, 4000)}`)
  if (t.visualData && t.visualData.trim()) parts.push(`Visual data:\n${clipLines(t.visualData, 2200)}`)
  if (t.notes && t.notes.trim()) parts.push(`Notes / uncertain: ${clip(t.notes, 500)}`)
  return parts.join('\n')
}

export function hasImageTwin(att: AttachmentMeta): boolean {
  return !!(att.twin && (att.twin.summary || att.twin.description))
}
