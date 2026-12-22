import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { ensureImageTwins, formatImageTwinForTool, parseImageTwin } from './imageTwin'
import { loadAttachmentMeta, storeAttachment } from '@/lib/vault/attachments'
import { attachmentState } from '@/lib/attachments/rules'
import { attachmentManifestBlock, attachmentTwinBlock } from '@/lib/attachments/manifest'
import type { AttachmentMeta, ImageTwin, ModelCapabilities } from '@/lib/attachments/types'
import type { ModelClient } from './models/types'

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const TEXT_ONLY: ModelCapabilities = {
  provider: 'ollama',
  model: 'text-only',
  vision: false,
  video: false,
  pdf: false,
  maxImageCount: 0,
  maxImageBytes: 0,
}
const VISION: ModelCapabilities = {
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  vision: true,
  video: true,
  pdf: true,
  maxImageCount: 10,
  maxImageBytes: 1024 * 1024,
}

let dir = ''
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-twin-'))
})
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

const TWIN_JSON = JSON.stringify({
  summary: 'Analytics dashboard with Q4 revenue chart and visible filters.',
  description:
    'A dark analytics dashboard screenshot. A large line chart on the left shows revenue rising through Q4. Three KPI cards sit above it and a filter panel is on the right.',
  ocrText: 'Revenue\nQ4 Total: $48,200\nChurn: 3.1%\nFilter: Last 90 days',
  visualData: 'Line chart: Q1 21k, Q2 27k, Q3 39k, Q4 48.2k. KPI cards: Revenue $48,200; Churn 3.1%; Active 1,204.',
  notes: 'Small footer text is blurry and unreadable.',
})

describe('image twin', () => {
  it('parses strict JSON, fenced JSON and falls back to prose', () => {
    const a = parseImageTwin(TWIN_JSON)!
    expect(a.summary).toContain('Analytics dashboard')
    expect(a.ocrText).toContain('Q4 Total')
    expect(a.visualData).toContain('48.2k')
    expect(a.notes).toContain('blurry')
    const fenced = parseImageTwin('```json\n' + TWIN_JSON + '\n```')!
    expect(fenced.description).toContain('dark analytics dashboard')
    const prose = parseImageTwin('A red bicycle leaning against a wall.')!
    expect(prose.summary).toBe('A red bicycle leaning against a wall.')
    expect(prose.notes).toMatch(/did not return structured JSON/)
    expect(parseImageTwin('')).toBeNull()
  })

  it('generates and saves the detailed twin once, then skips on later calls', async () => {
    const att = await storeAttachment(dir, { name: 'dashboard.png', bytes: PNG_1X1 })
    const chat = vi.fn(async () => ({ text: TWIN_JSON, toolCalls: [] }))
    const model: Pick<ModelClient, 'chat' | 'label'> = { label: 'fake · vision', chat }
    const updated = await ensureImageTwins(dir, [att], model)
    expect(updated).toHaveLength(1)
    expect(chat).toHaveBeenCalledTimes(1)
    const req = (chat.mock.calls[0] as unknown[])[0] as { messages: Array<{ content: string; attachments?: unknown[] }> }
    expect(req.messages[0].content).toContain('ocrText')
    expect(req.messages[1].attachments?.[0]).toMatchObject({ kind: 'image', mime: 'image/png' })
    const saved = await loadAttachmentMeta(dir, att.id)
    expect(saved?.twin?.summary).toContain('Analytics dashboard')
    expect(saved?.twin?.ocrText).toContain('Churn: 3.1%')
    expect(saved?.caption).toContain('Analytics dashboard')
    // Second call with stale meta still skips because disk metadata already has the twin.
    const again = await ensureImageTwins(dir, [att], model)
    expect(again).toHaveLength(0)
    expect(chat).toHaveBeenCalledTimes(1)
  })

  it('exposes twin content on non-vision models, manifest lines, read/view text and blocks', () => {
    const twin: ImageTwin = JSON.parse(TWIN_JSON) as ImageTwin
    const att: AttachmentMeta = {
      id: 'aaaaaaaaaaaaaaaa',
      kind: 'image',
      name: 'dashboard.png',
      mime: 'image/png',
      size: 1024,
      path: 'assets/chat/aaaaaaaaaaaaaaaa.png',
      width: 1600,
      height: 900,
      caption: twin.summary,
      twin,
    }
    expect(attachmentState(att, VISION).label).toBe('Image · sent as image')
    expect(attachmentState(att, TEXT_ONLY)).toMatchObject({ status: 'ready', label: 'Image · sent as saved description', mode: 'text' })
    const plain: AttachmentMeta = { ...att, twin: undefined, caption: undefined }
    expect(attachmentState(plain, TEXT_ONLY).status).toBe('unsupported')
    const manifest = attachmentManifestBlock([att])
    expect(manifest).toContain('Analytics dashboard')
    expect(manifest).toContain('has_text')
    const block = attachmentTwinBlock(att)
    expect(block).toContain('Description:')
    expect(block).toContain('Visible text (transcribed):\nRevenue')
    expect(block).toContain('Visual data:')
    expect(formatImageTwinForTool(att)).toContain('Visible text (OCR):')
    expect(formatImageTwinForTool(plain)).toBe('')
  })
})
