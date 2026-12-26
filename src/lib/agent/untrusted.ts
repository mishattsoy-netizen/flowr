/**
 * Untrusted-content fencing (5o.4): text fetched from the web or parsed out of external
 * documents is wrapped so the model can tell data from instructions. Tags inside the content
 * are neutralised so the block cannot be closed early.
 */
export function wrapUntrusted(source: string, content: string, attrs: Record<string, string | undefined> = {}): string {
  const safeSource = source.replace(/[^\w.:/@-]+/g, '_').slice(0, 120) || 'external'
  const extra = Object.entries(attrs)
    .filter(([, v]) => typeof v === 'string' && v.length > 0)
    .map(([k, v]) => ` ${k.replace(/[^\w-]+/g, '')}="${String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/[<>]/g, '')}"`)
    .join('')
  const safe = content.replace(/<\/?\s*untrusted_content[^>]*>/gi, (m) => m.replace(/</g, '&lt;'))
  return `<untrusted_content source="${safeSource}"${extra}>\n${safe}\n</untrusted_content>`
}
