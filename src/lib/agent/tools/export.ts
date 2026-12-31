import * as fs from 'node:fs'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ApprovalRequest, ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { defaultRoots, displayPath, readTextFile, resolveFileTarget, resolveWriteTarget } from '@/lib/files/access'
import { htmlToPdf } from '@/lib/export/browser'
import { formatDesignCheck, inspectHtml } from '@/lib/export/designCheck'
import { markdownToDocx } from '@/lib/export/docx'
import { markdownToPptx } from '@/lib/export/pptx'

/**
 * `export_document` (2026-12-25) — native PDF / DOCX / PPTX export with ZERO installs:
 *  - PDF: renders an HTML file (or inline HTML) with headless Edge/Chrome found by its real path;
 *  - DOCX / PPTX: built in-process from Markdown with the bundled `docx` / `pptxgenjs` libraries.
 * The agent never runs converter commands or installs packages for documents.
 */

export interface ExportToolsDeps {
  repo: Pick<VaultRepo, 'getConfig'>
  /** Override the PDF browser binary (tests): undefined = auto-detect, null = none found. */
  pdfBrowser?: string | null
}

const FORMATS = ['pdf', 'docx', 'pptx'] as const
type ExportFormat = (typeof FORMATS)[number]

function errorResult(error: string): string {
  return JSON.stringify({ error })
}

function str(args: Record<string, unknown>, key: string): string {
  const v = args[key]
  return typeof v === 'string' ? v.trim() : ''
}

function forwardSlashes(p: string): string {
  return p.split(path.sep).join('/').replace(/\\/g, '/')
}

function pill(display: string): string {
  return `[${path.basename(display)}](flowr:file/${forwardSlashes(display)})`
}

/** Flowr-managed places an exported document must not overwrite (same boundary as write_file). */
function managedOutReason(rel: string): string | null {
  const r = rel.replace(/\\/g, '/').replace(/^\/+/, '')
  const lower = r.toLowerCase()
  const top = lower.split('/')[0] ?? ''
  const owned: Record<string, string> = {
    notes: 'a Flowr note folder',
    canvases: 'a Flowr canvas folder',
    tasks: 'a Flowr task folder',
    chats: 'the Flowr chat transcripts',
    memories: 'Flowr memories',
    brain: 'Flowr brain data',
  }
  if (owned[top]) return owned[top]
  if (lower === 'flowr.yaml') return "Flowr's vault config"
  if (top === '.flowr' || top === '.git') return 'Flowr / git internals'
  if (/^skills\/[^/]+\/skill\.md$/i.test(r)) return 'a skill definition'
  return null
}

async function allowedRoots(deps: ExportToolsDeps, vaultDir: string): Promise<string[]> {
  let extra: string[] = []
  try {
    extra = (await deps.repo.getConfig()).files?.roots ?? []
  } catch {
    extra = []
  }
  const roots = defaultRoots(vaultDir)
  for (const raw of extra) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    try {
      const real = fs.realpathSync(raw.trim())
      if (!roots.includes(real)) roots.push(real)
    } catch {
      /* missing folder — ignored */
    }
  }
  return roots
}

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function createExportTools(deps: ExportToolsDeps): ToolDef[] {
  const exportDocument: ToolDef = {
    name: 'export_document',
    description:
      'Create a real document file natively — NO installs, NO converter commands. Formats: "pdf" (give html_path: an HTML file you wrote with write_file — inline CSS, @page rules, local images; or html: inline HTML), "docx" (Word — give md_path: a .md file or note path, or markdown: Markdown text) and "pptx" (slides — same Markdown input: "# " title slide, each "## " starts a slide, "- " lines are bullets, other lines are body text). `out` is the output path: vault-relative (e.g. "assets/documents/q3/report.pdf") or absolute inside the vault, home or an allowed folder; the right extension is added when missing and an existing file is replaced. Files outside the vault need the user\'s approval. This tool is the ONLY way to make PDF/DOCX/PPTX: never run msedge/chrome --print-to-pdf, wkhtmltopdf, pandoc, libreoffice or python scripts, and never install packages (pip install reportlab/fpdf/weasyprint, npm install …) for documents. Returns the created file with its size plus a ready-made flowr:file pill; cite it in your answer.',
    parameters: {
      type: 'object',
      required: ['format', 'out'],
      additionalProperties: false,
      properties: {
        format: { type: 'string', enum: [...FORMATS], description: 'pdf | docx | pptx' },
        out: {
          type: 'string',
          description: 'Output path (vault-relative like "assets/documents/q3/report.pdf" or absolute under the vault/home/allowed folders).',
        },
        html_path: { type: 'string', description: 'PDF source: existing .html file (vault-relative or allowed folder).' },
        html: { type: 'string', description: 'PDF source: inline HTML string (alternative to html_path).' },
        md_path: { type: 'string', description: 'DOCX/PPTX source: existing .md file or note path.' },
        markdown: { type: 'string', description: 'DOCX/PPTX source: Markdown text (alternative to md_path).' },
        title: { type: 'string', description: 'Optional document title (defaults to the first heading).' },
      },
    },
    capability: 'app',
    parallelSafe: false,
    approvalGated: true,
    timeoutMs: 150_000,
    execute: async (args, ctx) => {
      const vaultDir = ctx.vaultDir
      if (!vaultDir) return errorResult('No vault is open — export_document cannot start.')
      const format = str(args, 'format').toLowerCase() as ExportFormat
      if (!FORMATS.includes(format)) return errorResult('format must be "pdf", "docx" or "pptx".')
      const rawOut = str(args, 'out')
      if (!rawOut) return errorResult('out is required (e.g. "assets/documents/report.pdf").')

      const roots = await allowedRoots(deps, vaultDir)
      const outWithExt = rawOut.toLowerCase().endsWith(`.${format}`) ? rawOut : `${rawOut}.${format}`
      const target = resolveWriteTarget(vaultDir, outWithExt, { roots })
      if (!target.ok) return errorResult(target.error)
      const display = target.inVault && target.rel ? target.rel : target.abs
      if (target.inVault && target.rel) {
        const managed = managedOutReason(target.rel)
        if (managed) {
          return errorResult(
            `${display} is ${managed} — exported documents are plain files: choose a path like assets/documents/<name>.${format}.`,
          )
        }
      }

      // Resolve the source for this format.
      let htmlPath: string | undefined
      let html: string | undefined
      let markdown: string | undefined
      if (format === 'pdf') {
        const rawHtmlPath = str(args, 'html_path')
        if (rawHtmlPath) {
          const res = resolveFileTarget(vaultDir, rawHtmlPath, { roots })
          if (!res.ok) return errorResult(res.error)
          htmlPath = res.file.abs
        } else if (typeof args.html === 'string' && args.html.trim()) {
          html = args.html
        } else {
          return errorResult('PDF export needs html_path (an HTML file you wrote with write_file) or html (inline HTML).')
        }
      } else {
        const rawMdPath = str(args, 'md_path')
        if (rawMdPath) {
          const res = resolveFileTarget(vaultDir, rawMdPath, { roots })
          if (!res.ok) return errorResult(res.error)
          const read = readTextFile(res.file.abs, 400_000)
          if (read.binary || (!read.text && res.file.size > 0)) {
            return errorResult(`${displayPath(res.file)} is not readable Markdown text.`)
          }
          markdown = read.text
        } else if (typeof args.markdown === 'string' && args.markdown.trim()) {
          markdown = args.markdown
        } else {
          return errorResult(`${format.toUpperCase()} export needs md_path (a .md file or note) or markdown (Markdown text).`)
        }
      }

      // Writes outside the vault go through the approval card.
      if (!target.inVault) {
        if (typeof ctx.requestApproval !== 'function') {
          return errorResult('Writing this file outside the vault needs approval, but no approval channel is available here — export stopped.')
        }
        const req: ApprovalRequest = {
          id: randomUUID(),
          command: target.abs,
          prefix: 'export_document',
          description: `Create the ${format.toUpperCase()} document at ${target.abs}`,
          title: 'Write this file outside the vault?',
          note: 'This file is outside your vault folder.',
          allowAlways: false,
        }
        const decision = await ctx.requestApproval(req)
        if (decision === 'deny' || ctx.signal?.aborted) return errorResult(`User denied writing ${target.abs}.`)
      }

      const title = str(args, 'title') || undefined
      try {
        fs.mkdirSync(path.dirname(target.abs), { recursive: true })
        if (format === 'pdf') {
          const res = await htmlToPdf({
            ...(htmlPath ? { htmlPath } : {}),
            ...(html !== undefined ? { html } : {}),
            outAbs: target.abs,
            ...(deps.pdfBrowser !== undefined ? { browser: deps.pdfBrowser } : {}),
          })
          if (!res.ok) return errorResult(`Could not create the PDF: ${res.error}`)
        } else {
          const buf = format === 'docx' ? await markdownToDocx(markdown ?? '', { ...(title ? { title } : {}) }) : await markdownToPptx(markdown ?? '', { ...(title ? { title } : {}) })
          fs.writeFileSync(target.abs, buf)
        }
      } catch (err) {
        return errorResult(`Could not create ${display}: ${err instanceof Error ? err.message : String(err)}`)
      }

      let size = 0
      try {
        size = fs.statSync(target.abs).size
      } catch {
        return errorResult(`${display} was not created — the export produced no file.`)
      }
      if (size <= 0) return errorResult(`${display} is empty — the export failed.`)
      return `Created ${display} (${format.toUpperCase()}, ${formatKb(size)}).\n${pill(display)}`
    },
  }

  const designCheck: ToolDef = {
    name: 'design_check',
    description:
      'Deterministic pre-export QA for an HTML document / PDF source — call it BEFORE export_document and again after fixing. Renders the HTML in the same headless browser used for PDF export and measures the real layout: per-sheet content overflow (content or footer clipped by overflow:hidden), blank/trailing pages, web fonts actually loaded (Crimson Text / DM Sans / DM Mono — catches silent fallback to Times/Arial/Segoe), heading bottom-rules, hr placement (under a heading / stacked with another border), kicker/eyebrow above the title, header+footer repeating the same title, table issues (numeric header not right-aligned, clipped cells), raw TeX/LaTeX source (`$…$`, `\frac`), and body/heading font weights (400 body, 500 heading / 600 rare emphasis) & line-height. Returns PASS or a numbered FAIL list — fix every item, then re-run until PASS, then export. `html_path` is the vault-relative HTML file you wrote with write_file.',
    parameters: {
      type: 'object',
      required: ['html_path'],
      additionalProperties: false,
      properties: {
        html_path: { type: 'string', description: 'Existing .html file to check (vault-relative or under an allowed folder), e.g. "assets/documents/report/document.html".' },
      },
    },
    capability: 'app',
    parallelSafe: false,
    approvalGated: false,
    timeoutMs: 150_000,
    execute: async (args, ctx) => {
      const vaultDir = ctx.vaultDir
      if (!vaultDir) return errorResult('No vault is open — design_check cannot start.')
      const rawPath = str(args, 'html_path')
      if (!rawPath) return errorResult('html_path is required (the HTML file you wrote).')
      const roots = await allowedRoots(deps, vaultDir)
      const target = resolveFileTarget(vaultDir, rawPath, { roots })
      if (!target.ok) return errorResult(target.error)
      const report = await inspectHtml({
        htmlPath: target.file.abs,
        ...(deps.pdfBrowser !== undefined ? { browser: deps.pdfBrowser } : {}),
      })
      return formatDesignCheck(report).text
    },
  }
  return [designCheck, exportDocument]
}
