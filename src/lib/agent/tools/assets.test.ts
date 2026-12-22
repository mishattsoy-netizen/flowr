import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { ToolRegistry } from '../registry'
import { registerBuiltinTools } from './index'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { storeAttachment } from '@/lib/vault/attachments'

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

let vaultDir: string
let repo: VaultRepo
let reg: ToolRegistry
const ctx = () => ({ vaultDir })

async function call(name: string, args: Record<string, unknown> = {}, context: object = ctx()): Promise<string> {
  const tool = reg.get(name)
  if (!tool) throw new Error(`not registered: ${name}`)
  return tool.execute(args, context)
}

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-assets-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
  reg = new ToolRegistry()
  registerBuiltinTools(reg, { repo })
})
afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

describe('asset tools', () => {
  it('lists, searches, views and reads stored chat assets', async () => {
    const note = await storeAttachment(vaultDir, { name: 'meeting-notes.txt', bytes: Buffer.from('Decision: ship slice 5f') })
    const img = await storeAttachment(vaultDir, { name: 'whiteboard.png', bytes: PNG_1X1 })
    await fs.mkdir(path.join(vaultDir, 'chats'), { recursive: true })
    await fs.writeFile(
      path.join(vaultDir, 'chats', '2026-12-22-board.md'),
      `---\nid: k_x\ntitle: Board review\n---\n## User\n\nLook at ${img.path}\n`,
      'utf8',
    )
    const list = await call('list_assets')
    expect(list).toContain('meeting-notes.txt')
    expect(list).toContain('whiteboard.png')
    expect(list).toContain(`id=${note.id}`)
    const searchByName = await call('search_assets', { query: 'whiteboard' })
    expect(searchByName).toContain('whiteboard.png')
    expect(searchByName).toContain('Board review')
    const multiWord = await call('search_assets', { query: 'board whiteboard' })
    expect(multiWord).toContain('whiteboard.png')
    const multiWordList = await call('list_assets', { query: 'meeting notes' })
    expect(multiWordList).toContain('meeting-notes.txt')
    const searchByChat = await call('search_assets', { query: 'board review' })
    expect(searchByChat).toContain('whiteboard.png')
    const read = await call('read_attachment', { id: note.id })
    expect(read).toContain('Decision: ship slice 5f')
    const view = JSON.parse(await call('view_attachment', { path: img.path })) as { asset: { name: string; width?: number } }
    expect(view.asset.name).toBe('whiteboard.png')
    expect(view.asset.width).toBe(1)
  })

  it('attaches only assets/chat files, dedupes per turn, and rejects traversal/missing', async () => {
    const note = await storeAttachment(vaultDir, { name: 'report.txt', bytes: Buffer.from('hi') })
    const turnCtx = { vaultDir }
    const first = JSON.parse(await call('attach_asset', { id: note.id }, turnCtx)) as {
      attached: boolean
      attachments: Array<{ name: string; path: string }>
    }
    expect(first.attached).toBe(true)
    expect(first.attachments[0]).toMatchObject({ name: 'report.txt', path: note.path })
    const dup = await call('attach_asset', { id: note.id }, turnCtx)
    expect(dup).toContain('already attached')
    const traversal = await call('attach_asset', { path: 'notes/secret.md' }, turnCtx)
    expect(traversal).toContain('not found')
    const missing = await call('read_attachment', { id: 'ffffffffffffffff' }, turnCtx)
    expect(missing).toContain('not found')
  })

  it('returns a clear note for images without caption and supports captions', async () => {
    const img = await storeAttachment(vaultDir, { name: 'pixel.png', bytes: PNG_1X1 })
    const noCap = await call('read_attachment', { id: img.id })
    expect(noCap).toContain('no saved caption')
    const metaPath = path.join(vaultDir, '.flowr/cache/attachments/meta', `${img.id}.json`)
    const raw = JSON.parse(await fs.readFile(metaPath, 'utf8')) as Record<string, unknown>
    await fs.writeFile(metaPath, JSON.stringify({ ...raw, caption: 'A single dark pixel.' }), 'utf8')
    const withCap = await call('read_attachment', { id: img.id })
    expect(withCap).toContain('A single dark pixel.')
  })
})
