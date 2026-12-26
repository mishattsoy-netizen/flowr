import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import {
  assetChatReferences,
  classifyKind,
  findChatAsset,
  imageDimensions,
  listChatAssets,
  readChatAssetText,
  searchChatAssets,
  slimAssetMeta,
  sniffMime,
} from '@/lib/vault/attachments'
import { formatBytes, type AttachmentKind } from '@/lib/attachments/types'
import { errorResult, num, str } from './util'
import { wrapUntrusted } from '../untrusted'
import { formatImageTwinForTool } from '../imageTwin'

const ASSET_KINDS: AttachmentKind[] = ['image', 'pdf', 'text', 'video', 'audio', 'other']
const MAX_RESULTS = 50
const MAX_VAULT_ASSETS = 200

interface VaultAssetRow {
  path: string
  name: string
  kind: AttachmentKind
  mime: string
  size: number
  mtimeMs: number
  width?: number
  height?: number
}

async function readFileHead(abs: string, size: number): Promise<Buffer> {
  const fh = await fs.open(abs, 'r')
  try {
    const buf = Buffer.alloc(Math.min(size, 256 * 1024))
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
    return buf.subarray(0, bytesRead)
  } finally {
    await fh.close().catch(() => {})
  }
}

async function walkVaultAssets(
  vaultDir: string,
  opts: { includeChat?: boolean } = {},
): Promise<VaultAssetRow[]> {
  const root = path.join(vaultDir, 'assets')
  const out: VaultAssetRow[] = []
  const walk = async (dirAbs: string, relDir: string) => {
    let entries
    try {
      entries = await fs.readdir(dirAbs, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name
      if (rel === 'assets/chat' && !opts.includeChat) continue
      const abs = path.join(dirAbs, entry.name)
      if (entry.isDirectory()) {
        await walk(abs, rel)
        continue
      }
      if (!entry.isFile()) continue
      try {
        const st = await fs.stat(abs)
        if (!st.isFile()) continue
        const head = await readFileHead(abs, st.size)
        const mime = sniffMime(head, entry.name)
        const kind = classifyKind(mime)
        const dims = kind === 'image' ? imageDimensions(head, mime) : {}
        out.push({
          path: rel,
          name: entry.name,
          kind,
          mime,
          size: st.size,
          mtimeMs: st.mtimeMs,
          ...(dims.width && dims.height ? { width: dims.width, height: dims.height } : {}),
        })
      } catch {
        /* skip unreadable asset */
      }
    }
  }
  let st
  try {
    st = await fs.stat(root)
  } catch {
    return out
  }
  if (!st.isDirectory()) return out
  await walk(root, 'assets')
  return out
}

function describeVaultAsset(a: VaultAssetRow): string {
  const extra: string[] = [a.kind, formatBytes(a.size)]
  if (a.width && a.height) extra.push(`${a.width}×${a.height}`)
  extra.push(a.mtimeMs ? `modified ${new Date(a.mtimeMs).toISOString().slice(0, 10)}` : 'date unknown')
  return `${a.path} — ${extra.join(' · ')}`
}

function assetDate(meta: { createdAt?: number }): string {
  if (!meta.createdAt) return 'unknown date'
  try {
    return new Date(meta.createdAt).toISOString().slice(0, 10)
  } catch {
    return 'unknown date'
  }
}

function describeAsset(meta: Awaited<ReturnType<typeof listChatAssets>>[number]): string {
  const extra: string[] = [meta.kind, formatBytes(meta.size), assetDate(meta)]
  if (meta.width && meta.height) extra.push(`${meta.width}×${meta.height}`)
  if (meta.pages) extra.push(`${meta.pages} pages`)
  if (meta.chars) extra.push(`${meta.chars} chars`)
  if (meta.truncated) extra.push('text truncated')
  if (meta.caption) extra.push(`caption: "${meta.caption.slice(0, 200)}"`)
  return `asset ${meta.name} — ${extra.join(' · ')} (id=${meta.id})`
}

/** Dedupe attach_asset calls inside one model turn (ToolContext is per-turn). */
const attachedByContext = new WeakMap<object, Set<string>>()

export function assetTools(repo: VaultRepo): ToolDef[] {
  const vaultDir = () => repo.vaultDir
  return [
    {
      name: 'list_vault_assets',
      description:
        'List or search files in the vault assets folder (assets/**): images, PDFs, HTML/Markdown/text/data files used by notes. Returns vault-relative paths (assets/…), kinds, sizes and image dimensions. ALWAYS use this to check whether an image/file exists before referencing it in a note or report; never use run_command (dir/ls/find/type) or read_content for assets. Excludes assets/chat by default (use include_chat=true to include uploads). This does not attach files to chat — use list_assets/search_assets/attach_asset for chat uploads.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Match filename/path/kind, e.g. "showcase figure".' },
          kind: { type: 'string', enum: ASSET_KINDS, description: 'Only assets of this kind.' },
          include_chat: { type: 'boolean', description: 'Include assets/chat uploads (default false).' },
          limit: { type: 'number', description: `Max results (1–${MAX_VAULT_ASSETS}, default 80).` },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const kindRaw = str(args, 'kind')
        if (kindRaw && !ASSET_KINDS.includes(kindRaw as AttachmentKind)) {
          return errorResult(`kind must be one of ${ASSET_KINDS.join(', ')} (got "${kindRaw}").`)
        }
        const limit = Math.min(MAX_VAULT_ASSETS, Math.max(1, Math.trunc(num(args, 'limit') ?? 80)))
        const includeChat = args.include_chat === true
        const query = (str(args, 'query') ?? '').trim().toLowerCase()
        const tokens = query.split(/\s+/).filter(Boolean)
        let rows = await walkVaultAssets(vaultDir(), { includeChat })
        if (kindRaw) rows = rows.filter((r) => r.kind === kindRaw)
        if (tokens.length) {
          rows = rows.filter((r) => {
            const hay = `${r.path} ${r.name} ${r.kind} ${r.mime}`.toLowerCase()
            return tokens.every((t) => hay.includes(t))
          })
        }
        rows.sort((a, b) => a.path.localeCompare(b.path))
        if (!rows.length) {
          return query
            ? `No vault assets matched "${query}" under assets/.`
            : 'No files found under assets/.'
        }
        const sliced = rows.slice(0, limit)
        const tail = rows.length > limit ? `\n… ${rows.length - limit} more — narrow the query or raise limit.` : ''
        return sliced.map(describeVaultAsset).join('\n') + tail
      },
    },
    {
      name: 'copy_asset',
      description:
        'Copy a stored chat attachment (an uploaded image/file from list_assets/search_assets, under assets/chat/) into the vault assets folder so a note can embed it, e.g. dest "assets/showcase-figure.jpg". Use this instead of run_command copy/move; it refuses to overwrite an existing file unless overwrite=true and never deletes the original upload. Returns the new vault-relative path for Markdown like ![caption](assets/…).',
      parameters: {
        type: 'object',
        required: ['dest'],
        properties: {
          id: { type: 'string', description: 'Chat asset id (16 hex chars) from list_assets/search_assets.' },
          path: { type: 'string', description: 'Chat asset path under assets/chat/… as an alternative to id.' },
          dest: { type: 'string', description: 'Destination path under assets/ (e.g. "assets/showcase-figure.jpg" or a folder ending in /).' },
          overwrite: { type: 'boolean', description: 'Allow replacing an existing destination file (default false).' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const id = str(args, 'id')
        const rel = str(args, 'path')
        const destRaw = str(args, 'dest')
        if (!id && !rel) return errorResult('Provide id or path of the chat asset to copy.')
        if (!destRaw) return errorResult('dest is required, e.g. "assets/showcase-figure.jpg".')
        const asset = await findChatAsset(vaultDir(), { id, path: rel })
        if (!asset) return errorResult('Asset not found in assets/chat (or path is outside the chat assets folder).')
        let dest = destRaw.replace(/\\/g, '/').replace(/^\.?\//, '').trim()
        if (!dest.startsWith('assets/')) dest = `assets/${dest}`
        if (dest.endsWith('/')) dest += asset.name
        const normalized = path.posix.normalize(dest)
        if (
          !normalized.startsWith('assets/') ||
          normalized.startsWith('assets/chat/') ||
          normalized === 'assets/' ||
          normalized.split('/').some((part) => part === '..' || part === '' || part === '.')
        ) {
          return errorResult('dest must be a file path under assets/ (not assets/chat/…), e.g. "assets/showcase-figure.jpg".')
        }
        const absSrc = path.join(vaultDir(), asset.path)
        const absDest = path.join(vaultDir(), normalized)
        const exists = await fs
          .stat(absDest)
          .then(() => true)
          .catch(() => false)
        if (exists && args.overwrite !== true) {
          return errorResult(`"${normalized}" already exists. Pick another name or pass overwrite:true if you intend to replace it.`)
        }
        await fs.mkdir(path.dirname(absDest), { recursive: true })
        await fs.copyFile(absSrc, absDest)
        const st = await fs.stat(absDest)
        return `Copied "${asset.name}" to ${normalized} (${asset.kind} · ${formatBytes(st.size)}).\nEmbed it in a note with ![caption](${normalized}).`
      },
    },
    {
      name: 'list_assets',
      description:
        'List files uploaded in this vault as chat assets (assets/chat only: images, PDFs, text files, audio/video). Returns asset names, kinds, sizes, dates and ids. For note/project files under assets/ use list_vault_assets instead. Use search_assets to find a specific one; attach_asset sends an existing chat asset back to the user as an attachment card (only when the user explicitly asks).',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ASSET_KINDS, description: 'Only assets of this kind.' },
          limit: { type: 'number', description: `Max results (1–${MAX_RESULTS}, default 20).` },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const kindRaw = str(args, 'kind')
        if (kindRaw && !ASSET_KINDS.includes(kindRaw as AttachmentKind)) {
          return errorResult(`kind must be one of ${ASSET_KINDS.join(', ')} (got "${kindRaw}").`)
        }
        const limit = Math.min(MAX_RESULTS, Math.max(1, Math.trunc(num(args, 'limit') ?? 20)))
        const assets = await listChatAssets(vaultDir(), { kind: kindRaw as AttachmentKind | undefined, limit })
        if (!assets.length) return 'No chat assets found in this vault.'
        return assets.map(describeAsset).join('\n')
      },
    },
    {
      name: 'search_assets',
      description:
        'Search stored chat assets by filename, kind, date, size, id, caption, or the title of a chat where the asset was used. Returns asset handles (id) for attach_asset / read_attachment / view_attachment. Never print asset ids or vault paths in the final answer — use human names only.',
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Name, kind, date (YYYY-MM-DD), size, or chat title to match.' },
          kind: { type: 'string', enum: ASSET_KINDS, description: 'Optional kind filter.' },
          limit: { type: 'number', description: `Max results (1–${MAX_RESULTS}, default 20).` },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const query = str(args, 'query')
        if (!query) return errorResult('query is required.')
        const kindRaw = str(args, 'kind')
        if (kindRaw && !ASSET_KINDS.includes(kindRaw as AttachmentKind)) {
          return errorResult(`kind must be one of ${ASSET_KINDS.join(', ')} (got "${kindRaw}").`)
        }
        const limit = Math.min(MAX_RESULTS, Math.max(1, Math.trunc(num(args, 'limit') ?? 20)))
        const rows = await searchChatAssets(vaultDir(), query, { kind: kindRaw as AttachmentKind | undefined, limit })
        if (!rows.length) return `No chat assets matched "${query}".`
        return rows
          .map(({ asset, chats }) => {
            const used = chats.length ? ` — used in: ${chats.map((c) => c.title).join(', ')}` : ''
            return `${describeAsset(asset)}${used}`
          })
          .join('\n')
      },
    },
    {
      name: 'attach_asset',
      description:
        'Send an existing vault chat asset back to the user as an attachment card. Call this ONLY when the user explicitly asks to send/reuse/show/attach a previously uploaded file. Pass id (from list_assets/search_assets) or path ("assets/chat/<id>.<ext>"). Returns metadata for the UI card; after calling, confirm in plain words without printing ids or paths.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Asset id (16 hex chars) from list_assets/search_assets.' },
          path: { type: 'string', description: 'Asset path under assets/chat/… as an alternative to id.' },
        },
      },
      async execute(args, ctx) {
        const id = str(args, 'id')
        const rel = str(args, 'path')
        if (!id && !rel) return errorResult('Provide id or path.')
        const asset = await findChatAsset(vaultDir(), { id, path: rel })
        if (!asset) return errorResult('Asset not found in assets/chat (or path is outside the chat assets folder).')
        const key = ctx && typeof ctx === 'object' ? ctx : null
        if (key) {
          const seen = attachedByContext.get(key) ?? new Set<string>()
          if (seen.has(asset.id)) return errorResult(`"${asset.name}" is already attached to this reply.`)
          seen.add(asset.id)
          attachedByContext.set(key, seen)
        }
        return JSON.stringify({ attached: true, attachments: [slimAssetMeta(asset)] })
      },
    },
    {
      name: 'read_attachment',
      description:
        'Read the extracted text of a stored chat asset by id or path (text files and PDFs; images return a note that no OCR caption exists unless one is saved). Use this when an old attachment is listed in the attachment manifest but its full text is not in context.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Asset id (16 hex chars).' },
          path: { type: 'string', description: 'Asset path under assets/chat/… as an alternative to id.' },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const id = str(args, 'id')
        const rel = str(args, 'path')
        if (!id && !rel) return errorResult('Provide id or path.')
        const asset = await findChatAsset(vaultDir(), { id, path: rel })
        if (!asset) return errorResult('Asset not found in assets/chat (or path is outside the chat assets folder).')
        const text = await readChatAssetText(vaultDir(), asset)
        if (text.trim()) return wrapUntrusted('attachment', `[${asset.name}]\n${text}`, { name: asset.name })
        const twinText = formatImageTwinForTool(asset)
        if (twinText) return wrapUntrusted('attachment', twinText, { name: asset.name })
        if (asset.caption) return `[${asset.name}] caption: ${asset.caption}`
        if (asset.kind === 'image') {
          return `[${asset.name}] is an image (${asset.width && asset.height ? `${asset.width}×${asset.height}` : 'dimensions unknown'}); no saved caption/OCR text is available.`
        }
        return `[${asset.name}] has no extracted text${asset.notice ? ` — ${asset.notice}` : ''}.`
      },
    },
    {
      name: 'view_attachment',
      description:
        'Show metadata for a stored chat asset by id or path (kind, MIME, size, date, dimensions/pages, caption/preview, chat usage) without returning raw bytes. Use attach_asset to send the actual card to the user.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Asset id (16 hex chars).' },
          path: { type: 'string', description: 'Asset path under assets/chat/… as an alternative to id.' },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const id = str(args, 'id')
        const rel = str(args, 'path')
        if (!id && !rel) return errorResult('Provide id or path.')
        const asset = await findChatAsset(vaultDir(), { id, path: rel })
        if (!asset) return errorResult('Asset not found in assets/chat (or path is outside the chat assets folder).')
        const chats = await assetChatReferences(vaultDir(), asset.path)
        return JSON.stringify({
          asset: slimAssetMeta(asset),
          ...(asset.twin ? { twin: asset.twin } : {}),
          createdAt: asset.createdAt ? new Date(asset.createdAt).toISOString() : null,
          usedIn: chats,
        })
      },
    },
  ]
}
