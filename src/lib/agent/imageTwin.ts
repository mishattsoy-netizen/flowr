import type { AttachmentMeta, ImageTwin } from '@/lib/attachments/types'
import type { ModelClient } from './models/types'
import { loadAttachmentMeta, readAttachmentBytes, saveAttachmentMeta } from '@/lib/vault/attachments'

const TWIN_SYSTEM_PROMPT = `You create a faithful text twin of an image so later turns and text-only models can recall it without the pixels.
Return ONLY a JSON object (no markdown fences, no commentary) with exactly these keys:
{
  "summary": "one sentence gist (max 180 chars)",
  "description": "detailed 4-8 sentence description: main subjects, what is happening, setting/background, layout/composition, notable objects, colors/style, relationships, and any visible text context",
  "ocrText": "EVERY legible piece of text transcribed exactly, preserving line breaks where possible; empty string if none",
  "visualData": "for charts, diagrams, tables, screenshots or UIs: axes, labels, values, rows, panels, controls, key data points; empty string if not applicable",
  "notes": "unreadable/blurry/uncertain areas and ambiguity; empty string if none"
}
Be specific and factual. Never invent text or numbers you cannot read — put uncertainty in notes instead.`

function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return ''
  return v.replace(/\u0000/g, '').trim().slice(0, max)
}

/** Parse the twin JSON from a model response; tolerant of code fences and surrounding prose. */
export function parseImageTwin(raw: string): ImageTwin | null {
  if (!raw || !raw.trim()) return null
  let text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) text = text.slice(start, end + 1)
  try {
    const j = JSON.parse(text) as Record<string, unknown>
    const summary = cleanText(j.summary, 240)
    const description = cleanText(j.description, 4000)
    if (!summary && !description) return null
    return {
      summary: summary || description.split(/(?<=[.!?])\s/)[0].slice(0, 240),
      description: description || summary,
      ...(cleanText(j.ocrText, 12000) ? { ocrText: cleanText(j.ocrText, 12000) } : {}),
      ...(cleanText(j.visualData, 6000) ? { visualData: cleanText(j.visualData, 6000) } : {}),
      ...(cleanText(j.notes, 1500) ? { notes: cleanText(j.notes, 1500) } : {}),
    }
  } catch {
    // Some models ignore JSON instructions: keep the raw prose as a description fallback.
    const description = cleanText(raw, 4000)
    if (!description) return null
    return {
      summary: description.split(/(?<=[.!?])\s/)[0].slice(0, 240),
      description,
      notes: 'Model did not return structured JSON; raw description saved.',
    }
  }
}

export async function generateImageTwin(
  model: Pick<ModelClient, 'chat' | 'label'>,
  vaultDir: string,
  att: AttachmentMeta,
): Promise<ImageTwin | null> {
  if (att.kind !== 'image' || att.error) return null
  const { bytes } = await readAttachmentBytes(vaultDir, att.path)
  const res = await model.chat({
    messages: [
      { role: 'system', content: TWIN_SYSTEM_PROMPT },
      {
        role: 'user',
        content: `Create the text twin for the attached image "${att.name}". Return strict JSON only.`,
        attachments: [{ kind: 'image', mime: att.mime, data: bytes, name: att.name }],
      },
    ],
    effort: 'low',
  })
  const parsed = parseImageTwin(res.text ?? '')
  if (!parsed) return null
  return { ...parsed, generatedAt: Date.now(), model: model.label }
}

/**
 * Generate and persist structured image twins for any images that don't have one yet.
 * Safe to call in the background after the vision turn; failures are swallowed per image.
 */
export async function ensureImageTwins(
  vaultDir: string,
  metas: AttachmentMeta[],
  model: Pick<ModelClient, 'chat' | 'label'>,
): Promise<AttachmentMeta[]> {
  const updated: AttachmentMeta[] = []
  for (const att of metas) {
    if (att.kind !== 'image' || att.error) continue
    const current = (await loadAttachmentMeta(vaultDir, att.id)) ?? att
    if (current.twin) continue
    try {
      const twin = await generateImageTwin(model, vaultDir, current)
      if (!twin) continue
      const next: AttachmentMeta = { ...current, caption: current.caption || twin.summary, twin }
      await saveAttachmentMeta(vaultDir, next)
      updated.push(next)
    } catch {
      /* twin generation is best-effort; never fail the chat turn */
    }
  }
  return updated
}

export function formatImageTwinForTool(att: AttachmentMeta): string {
  const t = att.twin
  if (!t) return ''
  const parts: string[] = [`[${att.name}] image twin`]
  if (t.summary) parts.push(`Summary: ${t.summary}`)
  if (t.description) parts.push(`Description: ${t.description}`)
  if (t.ocrText) parts.push(`Visible text (OCR):\n${t.ocrText}`)
  if (t.visualData) parts.push(`Visual data:\n${t.visualData}`)
  if (t.notes) parts.push(`Notes: ${t.notes}`)
  return parts.join('\n')
}
