import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { ToolContext, ToolDef } from '../engine'
import { createConvertTools } from './convert'

let vaultDir: string
let tool: ToolDef

const tree = [
  { path: 'notes/Trading Journal.md', parent: 'notes', kind: 'note' as const, id: 'n_1', title: 'Trading Journal' },
  { path: 'notes/Guides/Vault Map.md', parent: 'notes/Guides', kind: 'note' as const, id: 'n_2', title: 'Vault Map' },
  { path: 'notes/Empty', parent: 'notes', kind: 'folder' as const },
]

function call(args: Record<string, unknown>, ctx: Partial<ToolContext> = {}): Promise<string> {
  return tool.execute(args, { vaultDir, ...ctx })
}

beforeEach(() => {
  vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-convert-'))
  fs.mkdirSync(path.join(vaultDir, 'assets', 'import'), { recursive: true })
  fs.writeFileSync(path.join(vaultDir, 'assets', 'import', 'chart.png'), 'png')
  const repo = { listTree: async () => tree as never } as never
  tool = createConvertTools({ repo })[0]
})

afterEach(() => {
  fs.rmSync(vaultDir, { recursive: true, force: true })
})

describe('convert_markdown tool', () => {
  it('resolves wiki links and asset embeds against the vault', async () => {
    const out = JSON.parse(
      await call({ content: '---\ntitle: Imported\ntags: [one]\n---\n\nSee [[Trading Journal|journal]], [[Vault Map]] and [[Missing Note]].\n\n![[chart.png]]\n\n#taggy\n', from: 'obsidian' }),
    ) as { markdown: string; title?: string; tags: string[]; changes: string[] }
    expect(out.title).toBe('Imported')
    expect(out.tags).toEqual(['one', 'taggy'])
    expect(out.markdown).toContain('[journal](flowr:note/notes/Trading Journal.md)')
    expect(out.markdown).toContain('[Vault Map](flowr:note/notes/Guides/Vault Map.md)')
    expect(out.markdown).toContain('Missing Note')
    expect(out.markdown).toContain('![chart.png](assets/import/chart.png)')
    expect(out.changes.join(' ')).toMatch(/2 wiki links/)
  })

  it('defaults to obsidian and rejects bad input', async () => {
    const ok = JSON.parse(await call({ content: 'Plain text' })) as { markdown: string }
    expect(ok.markdown).toBe('Plain text\n')
    const empty = JSON.parse(await call({ content: '   ' })) as { error?: string }
    expect(empty.error).toBeTruthy()
    const bad = JSON.parse(await call({ content: 'x', from: 'docx' })) as { error?: string }
    expect(bad.error).toContain('obsidian')
  })

  it('works without a vault open (assets stay plain text)', async () => {
    const out = JSON.parse(await call({ content: 'See [[Trading Journal]] and ![[chart.png]].', from: 'obsidian' }, { vaultDir: undefined })) as {
      markdown: string
      changes: string[]
    }
    expect(out.markdown).toContain('[Trading Journal](flowr:note/notes/Trading Journal.md)')
    expect(out.markdown).toContain('and chart.png.')
    expect(out.changes.join(' ')).toMatch(/chart\.png/)
  })
})
