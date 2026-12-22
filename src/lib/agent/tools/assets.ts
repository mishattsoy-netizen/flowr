import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import {
  assetChatReferences,
  findChatAsset,
  listChatAssets,
  readChatAssetText,
  searchChatAssets,
  slimAssetMeta,
} from '@/lib/vault/attachments'
import { formatBytes, type AttachmentKind } from '@/lib/attachments/types'
import { errorResult, num, str } from './util'
import { formatImageTwinForTool } from '../imageTwin'

const ASSET_KINDS: AttachmentKind[] = ['image', 'pdf', 'text', 'video', 'audio', 'other']
const MAX_RESULTS = 50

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
      name: 'list_assets',
      description:
        'List files stored in the vault chat assets folder (images, PDFs, text files, audio/video user uploaded earlier). Returns asset names, kinds, sizes, dates and ids. Use search_assets to find a specific one; attach_asset sends an existing asset back to the user as an attachment card (only when the user explicitly asks).',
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
        if (text.trim()) return `[${asset.name}]\n${text}`
        const twinText = formatImageTwinForTool(asset)
        if (twinText) return twinText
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
