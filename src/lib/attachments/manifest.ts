import { formatBytes, type AttachmentMeta } from './types'

function clip(s: string, max: number): string {
  const clean = s.replace(/\s+/g, ' ').trim()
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
    if (att.caption) bits.push(`"${clip(att.caption, 180)}"`)
    else if (att.preview && (att.kind === 'text' || att.kind === 'pdf')) bits.push(`"${clip(att.preview, 120)}"`)
    if (att.notice) bits.push(clip(att.notice, 120))
    if (att.error) bits.push(`error: ${clip(att.error, 120)}`)
    return `[a${startIndex + i}: ${att.name}, ${bits.join(', ')}, id=${att.id}]`
  })
}

export function attachmentManifestBlock(metas: AttachmentMeta[], startIndex = 1): string {
  if (!metas.length) return ''
  return `[Attachment manifest]\n${attachmentManifestLines(metas, startIndex).join('\n')}`
}
