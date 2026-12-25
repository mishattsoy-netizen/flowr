import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { ApprovalRequest, ToolContext, ToolDef } from '../engine'
import { createExportTools } from './export'

let base: string
let vaultDir: string
let extraDir: string
let tools: ToolDef[]

function tool(name: string): ToolDef {
  const t = tools.find((x) => x.name === name)
  if (!t) throw new Error(`missing tool: ${name}`)
  return t
}

function call(args: Record<string, unknown>, ctx: Partial<ToolContext> = {}): Promise<string> {
  return tool('export_document').execute(args, { vaultDir, ...ctx })
}

function errorOf(text: string): string {
  return (JSON.parse(text) as { error: string }).error
}

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-exporttool-'))
  vaultDir = path.join(base, 'vault')
  extraDir = path.join(base, 'extra')
  fs.mkdirSync(path.join(vaultDir, 'assets', 'documents'), { recursive: true })
  fs.mkdirSync(extraDir, { recursive: true })
  const repo = { getConfig: async () => ({ files: { roots: [extraDir] } }) }
  // pdfBrowser: null → PDF path reports "no browser" deterministically in tests
  tools = createExportTools({ repo: repo as never, pdfBrowser: null })
})

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe('export_document', () => {
  it('is capability app, not parallelSafe, approval-gated, with a clear description', () => {
    const t = tool('export_document')
    expect(t.capability).toBe('app')
    expect(t.parallelSafe).toBeFalsy()
    expect(t.approvalGated).toBe(true)
    expect(t.description).toMatch(/no installs/i)
  })

  it('creates a .docx from Markdown and returns a flowr:file pill', async () => {
    const out = await call({
      format: 'docx',
      out: 'assets/documents/brief.docx',
      markdown: '# Brief\n\nHello **docx**.\n\n- point one\n',
    })
    expect(out).toContain('Created assets/documents/brief.docx (DOCX,')
    expect(out).toContain('[brief.docx](flowr:file/assets/documents/brief.docx)')
    const bytes = fs.readFileSync(path.join(vaultDir, 'assets', 'documents', 'brief.docx'))
    expect(bytes.subarray(0, 2).toString()).toBe('PK')
  })

  it('creates a .pptx from a markdown file (md_path) and appends the extension when missing', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'deck.md'), '# Deck\n\n## Slide one\n\n- a\n- b\n', 'utf8')
    const out = await call({ format: 'pptx', out: 'assets/documents/deck', md_path: 'assets/deck.md' })
    expect(out).toContain('assets/documents/deck.pptx')
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'documents', 'deck.pptx')).subarray(0, 2).toString()).toBe('PK')
  })

  it('PDF: needs html_path or html, and reports a missing renderer without touching disk', async () => {
    expect(errorOf(await call({ format: 'pdf', out: 'assets/documents/x.pdf' }))).toContain('html_path')
    fs.writeFileSync(path.join(vaultDir, 'assets', 'doc.html'), '<h1>x</h1>')
    const out = await call({ format: 'pdf', out: 'assets/documents/x.pdf', html_path: 'assets/doc.html' })
    expect(errorOf(out)).toContain('No Chromium-based browser')
    expect(fs.existsSync(path.join(vaultDir, 'assets', 'documents', 'x.pdf'))).toBe(false)
  })

  it('refuses Flowr-managed output folders and missing inputs', async () => {
    expect(errorOf(await call({ format: 'docx', out: 'notes/report.docx', markdown: '# x' }))).toContain('Flowr note folder')
    expect(errorOf(await call({ format: 'pptx', out: 'tasks/deck.pptx', markdown: '# x' }))).toContain('Flowr task folder')
    expect(errorOf(await call({ format: 'docx', out: 'assets/x.docx' }))).toContain('md_path')
    expect(errorOf(await call({ format: 'docx', out: 'assets/x.docx', md_path: 'assets/nope.md' }))).toContain('File not found')
    expect(errorOf(await call({ format: 'html', out: 'assets/x' }))).toContain('format must be')
  })

  it('asks approval for an output outside the vault and respects deny', async () => {
    const outAbs = path.join(extraDir, 'outside.docx')
    const deny = vi.fn(async (_req: ApprovalRequest) => 'deny' as const)
    const denied = await call({ format: 'docx', out: outAbs, markdown: '# Outside' }, { requestApproval: deny })
    expect(errorOf(denied)).toContain('User denied')
    expect(deny).toHaveBeenCalledWith(expect.objectContaining({ title: 'Write this file outside the vault?', allowAlways: false }))
    expect(fs.existsSync(outAbs)).toBe(false)

    const allow = vi.fn(async () => 'allow_once' as const)
    const ok = await call({ format: 'docx', out: outAbs, markdown: '# Outside' }, { requestApproval: allow })
    expect(ok).toContain('Created')
    expect(fs.readFileSync(outAbs).subarray(0, 2).toString()).toBe('PK')

    const noChannel = await call({ format: 'docx', out: path.join(extraDir, 'two.docx'), markdown: '# x' })
    expect(errorOf(noChannel)).toContain('needs approval')
  })
})
