import * as fs from 'node:fs'
import type { AgentEvent, ToolDef, UiActionTarget } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { listSkills } from '@/lib/vault/skills'
import { defaultRoots, resolveFileTarget, displayPath } from '@/lib/files/access'

/**
 * Right-pane (split work surface) tools — Slice 5m.7c.
 * The server validates the target, then asks the renderer to open it via a `ui` event
 * (SSE `ui_action` frame → paneStore). The tool result includes a ready-made pill link.
 */

export interface PaneToolsDeps {
  repo: Pick<VaultRepo, 'listTree' | 'getConfig'>
}

function errorResult(error: string): string {
  return JSON.stringify({ error })
}

/** Allowed roots for file targets: default roots (vault + home) plus flowr.yaml `files.roots`. */
async function allowedRoots(repo: PaneToolsDeps['repo'], vaultDir: string): Promise<string[]> {
  let extra: string[] = []
  try {
    extra = (await repo.getConfig()).files?.roots ?? []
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
      /* missing folder — ignored, same as the viewer policy */
    }
  }
  return roots
}

function emitAction(ctx: { emit?: (e: AgentEvent) => void }, action: import('../engine').UiAction): void {
  try {
    ctx.emit?.({ type: 'ui', action })
  } catch {
    /* the UI channel is optional (unit tests call execute directly) */
  }
}

function baseName(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.pop() || p
}

export function createPaneTools(deps: PaneToolsDeps): ToolDef[] {
  const openInSplit: ToolDef = {
    name: 'open_in_split',
    description:
      'Open something in the right-hand side pane (the split work surface) so the user can see it next to the chat. It switches the split on when it is off and reuses the transient Focus tab unless keep: true (then a normal tab). Kinds: note / canvas / page — pass the vault path (e.g. notes/idea.md or notes/foo.page.html) or the exact title (Interactive Pages are NOT files — never open a .page.html with vault_file/file; the tool opens it as a page); skill — pass the skill name; vault_file — a plain file inside the vault (assets/…, projects/…), pass its path; file — any text, image, PDF or HTML file inside the vault, your home folder or allowed roots (absolute path or vault-relative); diff — the diff of a text file the agent wrote/edited (before the last edit vs now), pass its path; url — an http(s) address (opens the Preview tab, e.g. a dev server on localhost). Use it for deliverables and things worth seeing beside the work; do not re-open the note the user is already editing. Returns the opened target plus a pill link to cite in your answer.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['note', 'canvas', 'page', 'skill', 'vault_file', 'file', 'url', 'diff'], description: 'What to open. Interactive pages: use kind: page (never vault_file/file).' },
        path: { type: 'string', description: 'Vault path (note/canvas) or file path (vault_file/file).' },
        title: { type: 'string', description: 'Exact note/canvas title when you do not know the path.' },
        name: { type: 'string', description: 'Skill name (kind: skill).' },
        url: { type: 'string', description: 'http(s) URL (kind: url).' },
        keep: { type: 'boolean', description: 'true = keep as a normal tab instead of the reusable Focus tab.' },
      },
      required: ['kind'],
      additionalProperties: false,
    },
    capability: 'app',
    parallelSafe: false,
    approvalGated: false,
    execute: async (args, ctx) => {
      const vaultDir = ctx.vaultDir
      if (!vaultDir) return errorResult('No vault is open — open_in_split cannot show anything.')
      const kind = typeof args.kind === 'string' ? args.kind : ''
      const keep = args.keep === true
      const rawPath = typeof args.path === 'string' ? args.path.trim() : ''
      const rawTitle = typeof args.title === 'string' ? args.title.trim() : ''
      const rawName = typeof args.name === 'string' ? args.name.trim() : ''
      const rawUrl = typeof args.url === 'string' ? args.url.trim() : ''

      let target: UiActionTarget | null = null
      if (kind === 'note' || kind === 'canvas' || kind === 'page') {
        const tree = await deps.repo.listTree()
        const docs = tree.filter((e) => e.kind === kind)
        const hit = rawPath
          ? docs.find((e) => e.path === rawPath.replace(/\\/g, '/'))
          : rawTitle
            ? docs.find((e) => (e.title || '').toLowerCase() === rawTitle.toLowerCase())
            : undefined
        if (!hit) {
          return errorResult(
            rawPath
              ? `No ${kind} at "${rawPath}" in the vault.`
              : rawTitle
                ? `No ${kind} titled "${rawTitle}" in the vault.`
                : `path or title is required for kind: ${kind}.`,
          )
        }
        target = { kind, path: hit.path, ...(hit.title ? { title: hit.title } : {}) }
      } else if (kind === 'skill') {
        const name = rawName || rawPath
        if (!name) return errorResult('name is required for kind: skill.')
        const skill = listSkills(vaultDir).find(
          (s) => s.name.toLowerCase() === name.toLowerCase() || s.dir.toLowerCase() === name.toLowerCase(),
        )
        if (!skill) return errorResult(`No skill named "${name}" in this vault.`)
        target = { kind: 'skill', name: skill.name }
      } else if (kind === 'vault_file' || kind === 'file') {
        if (!rawPath) return errorResult(`path is required for kind: ${kind}.`)
        // Interactive Pages are Flowr entities, never plain files — open them in PageView.
        if (/\.page\.html$/i.test(rawPath.replace(/\\/g, '/'))) {
          const norm = rawPath.replace(/\\/g, '/').replace(/^\.?\/+/, '')
          const tree = await deps.repo.listTree()
          const hit = tree.find((e) => e.kind === 'page' && (e.path === norm || e.path.endsWith('/' + norm) || norm.endsWith(e.path)))
          if (hit) {
            target = { kind: 'page', path: hit.path, ...(hit.title ? { title: hit.title } : {}) }
          } else {
            return errorResult(`"${rawPath}" is an Interactive Page — open it with kind: page (pass its vault path or title), or create it with create_page. Never open .page.html as a plain file.`)
          }
        } else {
          // Exported design copies are never the deliverable — the editable board is. Refuse them
          // here so an agent cannot steal the pane with assets/exports/poster.svg.
          const normExport = rawPath.replace(/\\/g, '/').replace(/^\.?\/+/, '')
          if (/^assets\/exports\//i.test(normExport)) {
            return errorResult(
              `"${rawPath}" is an exported design file — the editable board is the deliverable. Open the board with open_in_split({ kind: "canvas", path | title }); the exported file stays a flowr:file link in the answer.`,
            )
          }
          const res = resolveFileTarget(vaultDir, rawPath, { roots: await allowedRoots(deps.repo, vaultDir) })
          if (!res.ok) return errorResult(res.error)
          if (kind === 'vault_file' && !res.file.inVault) {
            return errorResult(`"${rawPath}" is not inside the vault — use kind: file for files outside the vault.`)
          }
          target = { kind: 'file', path: displayPath(res.file) }
        }
      } else if (kind === 'diff') {
        if (!rawPath) return errorResult('path is required for kind: diff.')
        const res = resolveFileTarget(vaultDir, rawPath, { roots: await allowedRoots(deps.repo, vaultDir) })
        if (!res.ok) return errorResult(res.error)
        target = { kind: 'diff', path: displayPath(res.file) }
      } else if (kind === 'url') {
        if (!rawUrl) return errorResult('url is required for kind: url.')
        let parsed: URL
        try {
          parsed = new URL(rawUrl)
        } catch {
          return errorResult(`That is not a valid URL: ${rawUrl}`)
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return errorResult('Only http:// and https:// addresses can be opened in the preview tab.')
        }
        target = { kind: 'preview', url: parsed.toString() }
      } else {
        return errorResult('kind must be one of: note, canvas, page, skill, vault_file, file, url, diff.')
      }

      emitAction(ctx, { kind: 'open_in_split', target, ...(keep ? { keep: true } : {}) })

      let title: string
      let url = ''
      if (target.kind === 'skill') title = target.name
      else if (target.kind === 'preview') {
        url = target.url || ''
        try {
          title = new URL(url).host.replace(/^www\./, '') || 'Preview'
        } catch {
          title = 'Preview'
        }
      } else title = target.title || baseName(target.path || '')

      const pill =
        target.kind === 'skill'
          ? `[${title}](flowr:skill/${encodeURIComponent(target.name)})`
          : target.kind === 'preview'
            ? `<${url}>`
            : target.kind === 'page'
              ? `[${title}](flowr:page/${target.path})`
              : `[${title}](flowr:file/${target.path})`
      return `Opened ${title} in the right side pane (${keep ? 'a new tab' : 'the Focus tab'}).
${pill}`
    },
  }

  const closeSplit: ToolDef = {
    name: 'close_split',
    description:
      'Turn split view off — the right-hand pane closes and the main view fills the window again. Use it when the user asks to close the side pane or when a side-by-side look is finished.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    capability: 'app',
    parallelSafe: false,
    approvalGated: false,
    execute: async (_args, ctx) => {
      emitAction(ctx, { kind: 'close_split' })
      return 'Closed the right side pane (split view off).'
    },
  }

  const setSplit: ToolDef = {
    name: 'set_split',
    description:
      'Switch the split view on or off explicitly. mode "split" opens the right-hand pane beside the main view (keeping the current page); mode "single" closes the side pane. Use open_in_split instead when you also want to show something specific.',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['split', 'single'], description: '"split" = two columns, "single" = one column.' },
      },
      required: ['mode'],
      additionalProperties: false,
    },
    capability: 'app',
    parallelSafe: false,
    approvalGated: false,
    execute: async (args, ctx) => {
      const mode = args.mode === 'single' ? 'single' : args.mode === 'split' ? 'split' : ''
      if (!mode) return errorResult('mode must be "split" or "single".')
      emitAction(ctx, { kind: 'set_split', mode })
      return mode === 'split' ? 'Split view is on (right-hand pane open).' : 'Split view is off (single column).'
    },
  }

  return [openInSplit, closeSplit, setSplit]
}
