import * as fs from 'node:fs'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ApprovalRequest, ToolContext, ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import {
  NON_TEXT_KINDS,
  classifyFile,
  displayPath,
  isInsideRoot,
  readTextFile,
  resolveDirTarget,
  resolveFileTarget,
  resolveWriteTarget,
  rootsFromConfig,
  type FileKind,
} from '@/lib/files/access'
import { saveEditSnapshot } from '@/lib/files/editSnapshots'
import { errorResult, str } from './util'
import { resolveVaultTarget, VAULT_TARGET_PROPERTY } from './vaultTarget'

/** Read cap for `read_file` (characters of file content returned to the model). */
export const FILE_TOOL_READ_MAX_CHARS = 40_000
/** Write cap for `write_file` / `edit_file` (UTF-8 bytes of the written content). */
export const FILE_TOOL_WRITE_MAX_BYTES = 200 * 1024
/** Max files returned by `list_files`. */
export const FILE_TOOL_LIST_MAX = 20

const LIST_DEPTH_DEFAULT = 2
const LIST_DEPTH_MIN = 1
const LIST_DEPTH_MAX = 4
const LIST_SKIP = new Set(['.git', '.flowr', 'node_modules'])

export interface FileToolsDeps {
  repo: VaultRepo
}

function forwardSlashes(p: string): string {
  return p.split(path.sep).join('/').replace(/\\/g, '/')
}

function flowrFilePill(display: string): string {
  const name = path.basename(display)
  return `[${name}](flowr:file/${forwardSlashes(display)})`
}

function isNonTextKind(kind: FileKind): boolean {
  return (NON_TEXT_KINDS as readonly string[]).includes(kind)
}

/**
 * Flowr-managed locations that the raw file tools must never write (5m.7c tool boundary):
 * notes, canvases, tasks, chats, memories and brain data belong to the vault tools, and the
 * vault config / skills definitions have their own tools. Returns the reason or null.
 */
function flowrManagedReason(rel: string): string | null {
  const r = rel.replace(/\\/g, '/').replace(/^\/+/, '')
  const lower = r.toLowerCase()
  const top = lower.split('/')[0] ?? ''
  if (lower.endsWith('.page.html')) return 'an Interactive Page — edit it with update_page (find/replace edits) instead of the raw file tools'
  const owned: Record<string, string> = {
    notes: 'a Flowr note — use create_content / update_content instead',
    canvases: 'a Flowr canvas — use the canvas tools instead',
    tasks: 'a Flowr task — use create_task / update_tasks instead',
    chats: 'a Flowr chat transcript — the app writes chats, do not edit them by hand',
    memories: 'a Flowr memory — use create_memory / update_memory / delete_memory instead',
    brain: 'Flowr brain data — use the brain_* tools instead',
  }
  if (owned[top]) return owned[top]
  if (lower === 'flowr.yaml') return "Flowr's vault config — change it in Settings instead"
  if (top === '.flowr' || top === '.git') return 'Flowr / git internals'
  if (/^skills\/[^/]+\/skill\.md$/i.test(r)) return 'a skill definition — use create_skill / update_skill instead'
  return null
}

function managedWriteError(display: string, reason: string): string {
  return errorResult(
    `${display} is ${reason}. The file tools only write plain files (assets/, documents/, code, scripts, …); Flowr content (notes, canvases, tasks, chats, memories, brain) is written with the vault tools.`,
  )
}

function notTextError(display: string, kind: FileKind): string {
  return errorResult(
    `${display} is not a text file (${kind}) — the file tools only work with text. Use the viewer or attachment tools (view_attachment / read_attachment) instead.`,
  )
}

/** Cap secret files from the agent file tools (project roots must never leak keys). */
function secretPathReason(display: string): string | null {
  const base = path.basename(display).toLowerCase()
  if (base === '.env' || (base.startsWith('.env.') && !/\.(example|sample|template)$/.test(base))) {
    return 'a secret/environment file'
  }
  if (/\.(pem|key|p12|pfx)$/.test(base) || /^id_(rsa|ed25519|ecdsa)/.test(base) || base === '.npmrc' || base === '.netrc') {
    return 'a secret/key file'
  }
  return null
}

async function allowedRoots(
  repo: Pick<VaultRepo, 'getConfig'>,
  vaultDir: string,
  extraRoots: string[] = [],
  vaultOnly = false,
): Promise<string[]> {
  if (vaultOnly) return [vaultDir]
  let extra: string[] = []
  try {
    extra = (await repo.getConfig()).files?.roots ?? []
  } catch {
    extra = []
  }
  return rootsFromConfig(vaultDir, [...extra, ...extraRoots])
}

/** Relative file paths resolve against the project root in Code sessions, otherwise the vault. */
function fileBaseDir(ctx: ToolContext, vaultDir: string): string | undefined {
  return ctx.workspaceRoot && ctx.workspaceRoot !== vaultDir ? ctx.workspaceRoot : undefined
}

/** The assigned Code project root is trusted for this turn — no per-file outside-vault approval card. */
function isTrustedWorkspacePath(ctx: ToolContext, abs: string): boolean {
  const trusted = [ctx.workspaceRoot, ...(ctx.extraRoots ?? [])].filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
  if (!trusted.length) return false
  try {
    return isInsideRoot(trusted, abs)
  } catch {
    return false
  }
}

/** Ask the user before writing/editing a file outside the vault. Returns true only on an explicit allow. */
async function approveOutsideVault(
  ctx: ToolContext,
  opts: { display: string; prefix: 'write_file' | 'edit_file'; title: string; description: string },
): Promise<boolean> {
  if (typeof ctx.requestApproval !== 'function') return false
  const req: ApprovalRequest = {
    id: randomUUID(),
    command: path.resolve(opts.display),
    prefix: opts.prefix,
    description: opts.description,
    title: opts.title,
    note: 'This file is outside your vault folder.',
    allowAlways: false,
  }
  let decision: string
  try {
    decision = await ctx.requestApproval(req)
  } catch {
    return false
  }
  if (ctx.signal?.aborted) return false
  return decision === 'allow_once' || decision === 'allow_always'
}

function modelDescription(args: Record<string, unknown>, fallback: string): string {
  const d = typeof args.description === 'string' ? args.description.replace(/\s+/g, ' ').trim() : ''
  return d ? d.slice(0, 300) : fallback
}

const NO_APPROVAL_ERROR =
  'Writing outside the vault needs approval, but no approval channel is available here — nothing was written.'

export function createFileTools(deps: FileToolsDeps): ToolDef[] {
  return [
    {
      name: 'read_file',
      description:
        'Read any text file as plain text (code, html, json, csv, markdown, config, logs…). `path` is vault-relative (e.g. "assets/documents/q3/report.html", "skills/foo/SKILL.md") or an absolute path inside the vault, your home folder or a folder the user allowed. Returns the resolved path followed by the content, capped at 40,000 characters (a truncation marker is added when the file is longer). For large files pass `offset` (1-based start line) and `limit` (number of lines) to read just that range instead of the whole file; run search_files first to find the right place. Only text is readable: images, PDFs, audio and video are refused here — use view_attachment/read_attachment for those instead. For notes and tasks prefer read_content/search_content (they know Flowr metadata).',
      parameters: {
        type: 'object',
        required: ['path'],
        additionalProperties: false,
        properties: {
          path: {
            type: 'string',
            description: 'Vault-relative path (e.g. "assets/notes.txt") or absolute path under the vault, home or an allowed folder.',
          },
          offset: { type: 'integer', description: 'Optional 1-based start line for a ranged read (use with limit for large files).' },
          limit: { type: 'integer', description: 'Optional number of lines to return from offset (default 200 when offset is given).' },
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      capability: 'app',
      parallelSafe: true,
      resultCapChars: 48_000,
      async execute(args, ctx) {
        const raw = str(args, 'path')
        if (!raw) return errorResult('path is required.')
        const vt = await resolveVaultTarget(ctx, args, deps.repo, 'read_file')
        if (!vt.ok) return errorResult(vt.error)
        const vaultDir = vt.dir
        const roots = await allowedRoots(vt.repo, vaultDir, ctx.extraRoots, ctx.vaultOnly === true)
        const res = resolveFileTarget(vaultDir, raw, { roots, baseDir: fileBaseDir(ctx, vaultDir) })
        if (!res.ok) return errorResult(res.error)
        const file = res.file
        const display = displayPath(file)
        const secret = secretPathReason(display)
        if (secret) return errorResult(`${display} is ${secret} — Flowr's file tools never read secret files.`)
        const kind = classifyFile(file.abs)
        if (isNonTextKind(kind)) return notTextError(display, kind)
        const offsetArg = typeof args.offset === 'number' && Number.isFinite(args.offset) ? Math.trunc(args.offset) : NaN
        const limitArg = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.trunc(args.limit) : NaN
        if (Number.isFinite(offsetArg) || Number.isFinite(limitArg)) {
          // Ranged read: the whole file is scanned for line numbers, but only the requested
          // slice reaches the context — big files stay cheap.
          const full = readTextFile(file.abs, Number.MAX_SAFE_INTEGER)
          if (full.binary) {
            return errorResult(`${display} looks like a binary file and cannot be read as text.`)
          }
          if (file.size > 0 && !full.text.length) {
            return errorResult(`${display} is too large to read as text (${file.size} bytes). Use search_files or run_command instead.`)
          }
          const lines = full.text.split(/\r?\n/)
          const total = lines.length
          const start = Number.isFinite(offsetArg) ? Math.max(1, offsetArg) : 1
          if (start > total) {
            return errorResult(`${display} has ${total} lines — offset ${start} is past the end.`)
          }
          const count = Number.isFinite(limitArg) ? Math.max(1, limitArg) : 200
          const end = Math.min(total, start + count - 1)
          const chunk = lines.slice(start - 1, end).join('\n')
          const cut = chunk.length > FILE_TOOL_READ_MAX_CHARS
          const body = cut ? chunk.slice(0, FILE_TOOL_READ_MAX_CHARS) : chunk
          const tail = cut
            ? `\n\n… [lines ${start}–${end} cut at ${FILE_TOOL_READ_MAX_CHARS} characters — pass a smaller limit]`
            : `\n\n… [lines ${start}–${end} of ${total}]`
          return `${display}\n\n${body || '(empty lines)'}${tail}`
        }

        const read = readTextFile(file.abs, FILE_TOOL_READ_MAX_CHARS)
        if (read.binary) {
          return errorResult(
            `${display} looks like a binary file and cannot be read as text. Use the viewer or attachment tools (view_attachment / read_attachment) instead.`,
          )
        }
        if (file.size > 0 && !read.text.length) {
          return errorResult(`${display} is too large to read as text (${file.size} bytes). Use run_command or open it externally.`)
        }
        const body = read.text.length ? read.text : '(empty file)'
        const tail = read.truncated ? `\n\n… [truncated at ${FILE_TOOL_READ_MAX_CHARS} characters — the rest of the file is not shown]` : ''
        return `${display}\n\n${body}${tail}`
      },
    },
    {
      name: 'write_file',
      description:
        'Create a plain text file (or replace one with overwrite: true) — for assets, skills, code, html, scripts, configs and docs. `path` is vault-relative (e.g. "assets/documents/q3/report.html") or an absolute path inside the vault, your home folder or a folder the user allowed. `content` is the full text to write (at most 200 KB). An existing file is only replaced when overwrite: true is passed. Files OUTSIDE the vault need the user\'s approval (a card is shown before anything is written). Notes and tasks are NOT created here — use create_content/update_content for notes and create_task/update_tasks for tasks, and the file tools REFUSE Flowr-managed locations (notes/, canvases/, tasks/, chats/, memories/, brain/, flowr.yaml, skills/*/SKILL.md). There is no delete or move tool: files are never removed by this tool. Returns a ready-made flowr:file pill for the written file; cite it in your answer.',
      parameters: {
        type: 'object',
        required: ['path', 'content'],
        additionalProperties: false,
        properties: {
          path: {
            type: 'string',
            description: 'Vault-relative path (e.g. "assets/report.html") or absolute path under the vault, home or an allowed folder.',
          },
          content: { type: 'string', description: 'Full text content to write (empty string allowed).' },
          overwrite: { type: 'boolean', description: 'Must be true to replace a file that already exists.' },
          description: {
            type: 'string',
            description:
              'Optional one plain-language sentence explaining what this file is, shown to the user when an outside-vault write needs approval.',
          },
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      capability: 'app',
      parallelSafe: false,
      async execute(args, ctx) {
        const raw = str(args, 'path')
        if (!raw) return errorResult('path is required.')
        if (typeof args.content !== 'string') return errorResult('content is required (pass "" to write an empty file).')
        const content = args.content
        const bytes = Buffer.byteLength(content, 'utf8')
        if (bytes > FILE_TOOL_WRITE_MAX_BYTES) {
          return errorResult(
            `content is ${bytes} bytes — write_file stops at ${FILE_TOOL_WRITE_MAX_BYTES} bytes (${FILE_TOOL_WRITE_MAX_BYTES / 1024} KB). Split the file or generate it with run_command.`,
          )
        }
        const vt = await resolveVaultTarget(ctx, args, deps.repo, 'write_file')
        if (!vt.ok) return errorResult(vt.error)
        const vaultDir = vt.dir
        const roots = await allowedRoots(vt.repo, vaultDir, ctx.extraRoots, ctx.vaultOnly === true)
        const target = resolveWriteTarget(vaultDir, raw, { roots, baseDir: fileBaseDir(ctx, vaultDir) })
        if (!target.ok) return errorResult(target.error)
        const display = target.inVault && target.rel ? target.rel : target.abs
        const secret = secretPathReason(display)
        if (secret) return errorResult(`${display} is ${secret} — Flowr's file tools never write secret files.`)
        if (target.inVault && target.rel) {
          const managed = flowrManagedReason(target.rel)
          if (managed) return managedWriteError(display, managed)
        }

        const exists = fs.existsSync(target.abs)
        if (exists) {
          const kind = classifyFile(target.abs)
          if (isNonTextKind(kind)) return notTextError(display, kind)
          if (args.overwrite !== true) {
            return errorResult(`${display} already exists — pass overwrite: true to replace it.`)
          }
        }

        if (!target.inVault && !isTrustedWorkspacePath(ctx, target.abs)) {
          const ok = await approveOutsideVault(ctx, {
            display: target.abs,
            prefix: 'write_file',
            title: 'Write this file outside the vault?',
            description: modelDescription(args, `Write the file ${target.abs}`),
          })
          if (!ok) {
            if (typeof ctx.requestApproval !== 'function') return errorResult(NO_APPROVAL_ERROR)
            return errorResult(`User denied writing ${target.abs}.`)
          }
        }

        // Pre-edit snapshot for the pane's diff tab (5m.8c): what the file held before this write.
        let beforeText = ''
        if (exists) {
          try {
            const prev = readTextFile(target.abs, FILE_TOOL_READ_MAX_CHARS * 4)
            if (!prev.binary) beforeText = prev.text
          } catch {
            /* snapshot stays empty */
          }
        }
        try {
          fs.mkdirSync(path.dirname(target.abs), { recursive: true })
          fs.writeFileSync(target.abs, content, 'utf8')
        } catch (err) {
          return errorResult(`Could not write ${display}: ${err instanceof Error ? err.message : String(err)}`)
        }
        if (vaultDir) saveEditSnapshot(vaultDir, display, beforeText, { created: !exists })
        const verb = exists ? 'Updated' : 'Wrote'
        return `${verb} ${display} (${bytes} bytes).\n${flowrFilePill(display)}`
      },
    },
    {
      name: 'edit_file',
      description:
        'Change an existing text file with an exact substring replacement (plain text, NOT a regex). `path` is vault-relative or an absolute path inside the vault, your home folder or a folder the user allowed. `old` must match exactly (including whitespace/newlines) and occur once; if it occurs more than once either pass all: true to replace every occurrence or include more surrounding context. `new` replaces it (may be empty to remove the matched text). Only text files: images, PDFs and media are refused. Files OUTSIDE the vault need the user\'s approval. For notes use update_content instead (edit_file refuses Flowr-managed locations: notes/, canvases/, tasks/, chats/, memories/, brain/, flowr.yaml, skills/*/SKILL.md). There is no delete tool. Returns how many replacements were made plus a ready-made flowr:file pill; cite it in your answer.',
      parameters: {
        type: 'object',
        required: ['path', 'old', 'new'],
        additionalProperties: false,
        properties: {
          path: {
            type: 'string',
            description: 'Vault-relative path (e.g. "assets/report.html") or absolute path under the vault, home or an allowed folder.',
          },
          old: { type: 'string', description: 'Exact text to find (must not be empty).' },
          new: { type: 'string', description: 'Text that replaces each match (may be empty).' },
          all: { type: 'boolean', description: 'Replace every occurrence instead of requiring a unique match.' },
          description: {
            type: 'string',
            description:
              'Optional one plain-language sentence explaining the edit, shown to the user when an outside-vault edit needs approval.',
          },
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      capability: 'app',
      parallelSafe: false,
      async execute(args, ctx) {
        const raw = str(args, 'path')
        if (!raw) return errorResult('path is required.')
        if (typeof args.old !== 'string' || typeof args.new !== 'string') {
          return errorResult('old and new are required (new may be an empty string).')
        }
        const oldText = args.old
        const newText = args.new
        if (!oldText) return errorResult('old must not be empty — pass the exact text to replace.')
        const vt = await resolveVaultTarget(ctx, args, deps.repo, 'edit_file')
        if (!vt.ok) return errorResult(vt.error)
        const vaultDir = vt.dir
        const roots = await allowedRoots(vt.repo, vaultDir, ctx.extraRoots, ctx.vaultOnly === true)
        const res = resolveFileTarget(vaultDir, raw, { roots, baseDir: fileBaseDir(ctx, vaultDir) })
        if (!res.ok) return errorResult(res.error)
        const file = res.file
        const display = displayPath(file)
        const secret = secretPathReason(display)
        if (secret) return errorResult(`${display} is ${secret} — Flowr's file tools never edit secret files.`)
        if (file.inVault && file.rel) {
          const managed = flowrManagedReason(file.rel)
          if (managed) return managedWriteError(display, managed)
        }
        const kind = classifyFile(file.abs)
        if (isNonTextKind(kind)) return notTextError(display, kind)

        const read = readTextFile(file.abs, Number.MAX_SAFE_INTEGER)
        if (read.binary) {
          return errorResult(`${display} looks like a binary file and cannot be edited as text.`)
        }
        if (!read.text.length && file.size > 0) {
          return errorResult(`${display} is too large to edit as text (${file.size} bytes). Use run_command or another editor.`)
        }
        const text = read.text
        const occurrences = text.split(oldText).length - 1
        if (occurrences === 0) return errorResult(`old text not found in ${display}.`)
        if (occurrences > 1 && args.all !== true) {
          return errorResult(
            `old text appears ${occurrences} times in ${display} — pass all: true to replace every occurrence, or include more surrounding context so it matches only once.`,
          )
        }
        let next: string
        let replaced: number
        if (args.all === true) {
          next = text.split(oldText).join(newText)
          replaced = occurrences
        } else {
          const idx = text.indexOf(oldText)
          next = text.slice(0, idx) + newText + text.slice(idx + oldText.length)
          replaced = 1
        }
        if (Buffer.byteLength(next, 'utf8') > FILE_TOOL_WRITE_MAX_BYTES) {
          return errorResult(
            `the edited file would be larger than ${FILE_TOOL_WRITE_MAX_BYTES} bytes (${FILE_TOOL_WRITE_MAX_BYTES / 1024} KB) — edit_file refuses it.`,
          )
        }

        if (!file.inVault && !isTrustedWorkspacePath(ctx, file.abs)) {
          const ok = await approveOutsideVault(ctx, {
            display: file.abs,
            prefix: 'edit_file',
            title: 'Edit this file outside the vault?',
            description: modelDescription(args, `Edit the file ${file.abs}`),
          })
          if (!ok) {
            if (typeof ctx.requestApproval !== 'function') return errorResult(NO_APPROVAL_ERROR)
            return errorResult(`User denied writing ${file.abs}.`)
          }
        }

        try {
          fs.writeFileSync(file.abs, next, 'utf8')
        } catch (err) {
          return errorResult(`Could not write ${display}: ${err instanceof Error ? err.message : String(err)}`)
        }
        if (vaultDir) saveEditSnapshot(vaultDir, display, text, { created: false })
        return `Replaced ${replaced} occurrence${replaced === 1 ? '' : 's'} in ${display}.\n${flowrFilePill(display)}`
      },
    },
    {
      name: 'list_files',
      description:
        'List the files in a folder on disk (recursively, files only). `path` is omitted for the vault root, or a vault-relative / absolute folder inside the vault, your home folder or a folder the user allowed. `depth` is how many folder levels to descend (1–4, default 2). `.git`, `.flowr` and `node_modules` are skipped. Returns paths relative to the listed folder, sorted, capped at 20 files (a "… N more not shown" line is added when there are more). For notes/tasks/chats use list_content/list_tasks/list_chats instead.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', description: 'Folder to list: vault-relative, absolute under an allowed root, or omitted for the vault root.' },
          depth: { type: 'number', description: `Folder levels to descend (1–${LIST_DEPTH_MAX}, default ${LIST_DEPTH_DEFAULT}).` },
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      capability: 'app',
      parallelSafe: true,
      async execute(args, ctx) {
        const vt = await resolveVaultTarget(ctx, args, deps.repo, 'list_files')
        if (!vt.ok) return errorResult(vt.error)
        const vaultDir = vt.dir
        const rawPath = str(args, 'path')
        const roots = await allowedRoots(vt.repo, vaultDir, ctx.extraRoots, ctx.vaultOnly === true)
        const dirRes = resolveDirTarget(vaultDir, rawPath, { roots, baseDir: fileBaseDir(ctx, vaultDir) })
        if (!dirRes.ok) return errorResult(dirRes.error)
        const dir = dirRes.dir
        const display = dir.inVault ? dir.rel || '.' : dir.abs

        const rawDepth = typeof args.depth === 'number' && Number.isFinite(args.depth) ? Math.trunc(args.depth) : LIST_DEPTH_DEFAULT
        const depth = Math.min(LIST_DEPTH_MAX, Math.max(LIST_DEPTH_MIN, rawDepth))

        const files: string[] = []
        const walk = (absDir: string, prefix: string, level: number): void => {
          let entries: fs.Dirent[]
          try {
            entries = fs.readdirSync(absDir, { withFileTypes: true })
          } catch {
            return
          }
          entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
          for (const e of entries) {
            if (LIST_SKIP.has(e.name)) continue
            const rel = prefix ? `${prefix}/${e.name}` : e.name
            if (e.isDirectory()) {
              if (level < depth) walk(path.join(absDir, e.name), rel, level + 1)
            } else if (e.isFile()) {
              files.push(rel)
            }
          }
        }
        walk(dir.abs, '', 1)

        if (!files.length) return `No files in ${display}.`
        const shown = files.slice(0, FILE_TOOL_LIST_MAX)
        const lines = [...shown]
        if (files.length > shown.length) lines.push(`… ${files.length - shown.length} more not shown`)
        return lines.join('\n')
      },
    },
    {
      name: 'search_files',
      description:
        'Search file names and text contents under a folder — or inside one file when `path` is a file — for a regular expression (case-insensitive). `pattern` is a JavaScript regex (e.g. "runTurn\\\\(", "TODO|FIXME", "functionName"). `path` is relative to the project root in Code sessions (otherwise the vault root) or absolute inside an allowed folder; omitted searches the whole base folder. Skips .git, .flowr, node_modules, binary/large files and secret files (.env, keys). Use this instead of run_command grep/findstr/Select-String when searching code or documents. Returns matching paths with line numbers and short snippets, capped at 50 results.',
      parameters: {
        type: 'object',
        required: ['pattern'],
        additionalProperties: false,
        properties: {
          pattern: { type: 'string', description: 'JavaScript regular expression to search for (case-insensitive).' },
          path: { type: 'string', description: 'Optional folder or single file to search: relative to the project root (Code) or vault root, or absolute under an allowed root.' },
          max_results: { type: 'number', description: 'Optional maximum matches (1–50, default 30).' },
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      capability: 'app',
      parallelSafe: true,
      async execute(args, ctx) {
        const pattern = str(args, 'pattern')
        if (!pattern) return errorResult('pattern is required.')
        let re: RegExp
        try {
          re = new RegExp(pattern, 'i')
        } catch (e) {
          return errorResult(`Invalid pattern: ${e instanceof Error ? e.message : String(e)}`)
        }
        const vt = await resolveVaultTarget(ctx, args, deps.repo, 'search_files')
        if (!vt.ok) return errorResult(vt.error)
        const vaultDir = vt.dir
        const roots = await allowedRoots(vt.repo, vaultDir, ctx.extraRoots, ctx.vaultOnly === true)
        const rawPath = str(args, 'path')
        const baseDir = vt.dir === ctx.vaultDir ? fileBaseDir(ctx, vaultDir) : undefined
        const rawPathTrim = (rawPath ?? '').trim()
        const dirRes = resolveDirTarget(vaultDir, rawPath, { roots, baseDir })
        // A path to a single FILE is accepted too: search just that file. Models routinely pass
        // src/data/store.ts here; the old folder-only check answered "Not a folder: …" and wasted a call.
        let singleFile: { abs: string; label: string } | null = null
        let dirAbs: string | null = null
        let display: string
        if (dirRes.ok) {
          dirAbs = dirRes.dir.abs
          display = dirRes.dir.inVault ? dirRes.dir.rel || '.' : dirRes.dir.abs
        } else if (rawPathTrim) {
          const fileRes = resolveFileTarget(vaultDir, rawPathTrim, { roots, baseDir })
          if (!fileRes.ok) return errorResult(dirRes.error)
          const baseName = path.basename(fileRes.file.abs)
          if (secretPathReason(baseName)) return errorResult(`Refusing to search a secret file: ${rawPathTrim}`)
          singleFile = {
            abs: fileRes.file.abs,
            label: fileRes.file.inVault ? (fileRes.file.rel ?? baseName) : fileRes.file.abs,
          }
          display = singleFile.label
        } else {
          return errorResult(dirRes.error)
        }
        const rawMax = typeof args.max_results === 'number' && Number.isFinite(args.max_results) ? Math.trunc(args.max_results) : 30
        const maxResults = Math.min(50, Math.max(1, rawMax))
        const MAX_FILE_BYTES = 1024 * 1024
        const MAX_FILES_SCANNED = 3000
        const MAX_DEPTH = 8
        const hits: string[] = []
        let truncated = false
        let filesScanned = 0
        const scanFile = (abs: string, rel: string): void => {
          if (truncated || hits.length >= maxResults) {
            truncated = true
            return
          }
          filesScanned += 1
          if (filesScanned > MAX_FILES_SCANNED) {
            truncated = true
            return
          }
          if (re.test(rel)) {
            hits.push(`${rel} (file name match)`)
            if (hits.length >= maxResults) {
              truncated = true
              return
            }
          }
          let stat: fs.Stats
          try {
            stat = fs.statSync(abs)
          } catch {
            return
          }
          if (!stat.isFile() || stat.size === 0 || stat.size > MAX_FILE_BYTES) return
          let body: string
          try {
            body = fs.readFileSync(abs, 'utf8')
          } catch {
            return
          }
          if (body.includes('\u0000')) return
          const lines = body.split(/\r?\n/)
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i]
            if (!line || line.length > 4000) continue
            re.lastIndex = 0
            if (!re.test(line)) continue
            const snippet = line.trim().slice(0, 240)
            hits.push(`${rel}:${i + 1}: ${snippet}`)
            if (hits.length >= maxResults) {
              truncated = true
              return
            }
          }
        }
        const walk = (absDir: string, prefix: string, depth: number): void => {
          if (truncated || depth > MAX_DEPTH) return
          let entries: fs.Dirent[]
          try {
            entries = fs.readdirSync(absDir, { withFileTypes: true })
          } catch {
            return
          }
          entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
          for (const e of entries) {
            if (truncated || hits.length >= maxResults) {
              truncated = true
              return
            }
            if (LIST_SKIP.has(e.name) || secretPathReason(e.name)) continue
            const rel = prefix ? `${prefix}/${e.name}` : e.name
            const abs = path.join(absDir, e.name)
            if (e.isDirectory()) {
              walk(abs, rel, depth + 1)
              continue
            }
            if (e.isFile()) scanFile(abs, rel)
          }
        }
        if (singleFile) scanFile(singleFile.abs, singleFile.label)
        else if (dirAbs) walk(dirAbs, '', 0)
        if (!hits.length) return `No matches for /${pattern}/ in ${display}.`
        const tail = truncated ? `\n… stopped at ${maxResults} results` : ''
        return `Matches for /${pattern}/ in ${display} (${hits.length}):\n${hits.join('\n')}${tail}`
      },
    },
  ]
}
