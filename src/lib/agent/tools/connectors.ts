import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { listConnectors } from '@/lib/connectors/store'
import { runConnector, telegramSend, telegramSendFile } from '@/lib/connectors/runtime'
import * as nodeFs from 'node:fs/promises'
import * as nodePath from 'node:path'
import { errorResult, str } from './util'

const MAX_FETCH_CHARS = 60_000

/**
 * Connector tools for the agent (built on the in-process connector runtime):
 * - telegram_send: push a message to the user's allowlisted Telegram chat from any chat/routine.
 * - telegram_send_file: deliver a vault file/photo/PDF to the user's Telegram as an attachment.
 * - connector_fetch: read a configured web source (http-json connector) with the runtime's cache.
 */
export function connectorTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'telegram_send',
      description:
        'Send a Telegram message to the user through their connected Flowr Telegram bot. Use it when the user asks to send/notify/ping them on Telegram (e.g. "research X and send me the report to Telegram" from the app, or a scheduled report). Only allowlisted Telegram chats can be messaged; chat_id defaults to the first allowlisted chat. text is plain Telegram text (up to ~3800 chars per message, longer is split); keep reports compact and readable on a phone.',
      parameters: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string', description: 'Message text to deliver on Telegram.' },
          chat_id: { type: 'string', description: 'Optional Telegram chat id (must be allowlisted). Defaults to the first allowlisted chat.' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const text = typeof args.text === 'string' ? args.text.trim() : ''
        if (!text) return errorResult('text is required.')
        const conn = listConnectors(repo.vaultDir).find((c) => c.kind === 'telegram' && c.enabled)
        if (!conn) return errorResult('No enabled Telegram connector. Set one up in Flowr → Plugins → Connectors → Telegram first.')
        const allow = (conn.config.allow ?? []).map((x) => String(x).trim()).filter(Boolean)
        if (!allow.length) return errorResult('Telegram is connected but no chat id is allowlisted yet — add the user\'s chat id in Plugins → Connectors → Telegram.')
        const chatId = str(args, 'chat_id')?.trim() || allow[0]
        if (!allow.includes(chatId)) return errorResult(`Telegram chat ${chatId} is not allowlisted (allowed: ${allow.join(', ')}).`)
        const res = await telegramSend(repo.vaultDir, chatId, text)
        if (!res.ok) return errorResult(`Telegram send failed: ${res.error || 'unknown error'}`)
        return `Sent Telegram message to chat ${chatId} (${text.length} chars).`
      },
    },
    {
      name: 'telegram_send_file',
      description:
        'Send a file, image or PDF from the vault to the user on Telegram as a real attachment (photo for jpeg/png/webp ≤10 MB, document otherwise, max 50 MB). Use it whenever the user asks you to send/export a file, PDF, note, screenshot or image to Telegram — e.g. after export_document or when a note/asset should arrive on their phone. path is relative to the vault root (notes/..., assets/..., exports/...); caption is optional text under the file. Only allowlisted Telegram chats can be messaged; chat_id defaults to the first allowlisted chat.',
      parameters: {
        type: 'object',
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'Vault-relative file path (e.g. assets/report.pdf or notes/plan.md).' },
          caption: { type: 'string', description: 'Optional caption shown under the file.' },
          chat_id: { type: 'string', description: 'Optional Telegram chat id (must be allowlisted). Defaults to the first allowlisted chat.' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const raw = str(args, 'path')?.trim() ?? ''
        if (!raw) return errorResult('path is required.')
        if (nodePath.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw) || raw.split(/[\\/]/).includes('..')) {
          return errorResult('path must be a vault-relative path without .. or drive letters.')
        }
        const conn = listConnectors(repo.vaultDir).find((c) => c.kind === 'telegram' && c.enabled)
        if (!conn) return errorResult('No enabled Telegram connector. Set one up in Flowr → Plugins → Connectors → Telegram first.')
        const allow = (conn.config.allow ?? []).map((x) => String(x).trim()).filter(Boolean)
        if (!allow.length) return errorResult('Telegram is connected but no chat id is allowlisted yet — add the user\'s chat id in Plugins → Connectors → Telegram.')
        const chatId = str(args, 'chat_id')?.trim() || allow[0]
        if (!allow.includes(chatId)) return errorResult(`Telegram chat ${chatId} is not allowlisted (allowed: ${allow.join(', ')}).`)
        const root = nodePath.resolve(repo.vaultDir)
        const abs = nodePath.resolve(root, raw)
        if (!abs.startsWith(root + nodePath.sep)) return errorResult('path escapes the vault.')
        let st: { isFile(): boolean; size: number }
        try {
          st = await nodeFs.stat(abs)
        } catch {
          return errorResult(`File not found in vault: ${raw}`)
        }
        if (!st.isFile()) return errorResult(`Not a file: ${raw}`)
        if (st.size > 50 * 1024 * 1024) return errorResult(`File is too large for Telegram (${(st.size / 1048576).toFixed(1)} MB, limit 50 MB).`)
        const bytes = await nodeFs.readFile(abs)
        const filename = nodePath.basename(abs)
        const ext = nodePath.extname(filename).toLowerCase()
        const MIME: Record<string, string> = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.gif': 'image/gif',
          '.pdf': 'application/pdf',
          '.md': 'text/markdown',
          '.txt': 'text/plain',
          '.json': 'application/json',
          '.csv': 'text/csv',
          '.html': 'text/html',
          '.zip': 'application/zip',
          '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        }
        const caption = str(args, 'caption')?.trim()
        const res = await telegramSendFile(repo.vaultDir, chatId, {
          bytes,
          filename,
          mime: MIME[ext] ?? 'application/octet-stream',
          ...(caption ? { caption } : {}),
        })
        if (!res.ok) return errorResult(`Telegram file send failed: ${res.error || 'unknown error'}`)
        const size = bytes.length < 1024 ? `${bytes.length} B` : `${(bytes.length / 1024).toFixed(1)} KB`
        return `Sent file ${filename} (${size}) to Telegram chat ${chatId} via ${res.method}.`
      },
    },
    {
      name: 'connector_fetch',
      description:
        'Read data from a configured Flowr web connector (Plugins → Connectors http sources / APIs). Pass the connector id or name; refresh: true bypasses the cache. Returns JSON/text (capped at 60k chars) from the connector runtime — cached results may be slightly stale (ttl set per connector). Use connector data for live prices, feeds, news or dashboards instead of web_search when the user configured a source.',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Connector id (cn_…) or connector name.' },
          refresh: { type: 'boolean', description: 'Bypass the TTL cache and fetch fresh data.' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const q = str(args, 'id')?.trim() ?? ''
        if (!q) return errorResult('id is required.')
        const sources = listConnectors(repo.vaultDir).filter((c) => c.kind === 'http-json' && c.enabled)
        if (!sources.length) return errorResult('No web connectors configured yet. Add one in Flowr → Plugins → Connectors (HTTP source).')
        const ql = q.toLowerCase()
        const hit =
          sources.find((c) => c.id === q) ||
          sources.find((c) => c.name.trim().toLowerCase() === ql) ||
          (sources.length === 1 ? sources[0] : undefined)
        if (!hit) return errorResult(`Unknown connector "${q}". Available: ${sources.map((c) => `${c.name} (${c.id})`).join(', ')}.`)
        const res = await runConnector(repo.vaultDir, hit.id, args.refresh === true ? 'refresh' : 'fetch')
        if (!res.ok) return errorResult(`Connector ${hit.name} failed: ${res.error || 'unknown error'}`)
        let out: string
        try {
          out = typeof res.data === 'string' ? res.data : JSON.stringify(res.data)
        } catch {
          out = String(res.data)
        }
        if (out.length > MAX_FETCH_CHARS) out = `${out.slice(0, MAX_FETCH_CHARS)}\\n…[truncated ${out.length - MAX_FETCH_CHARS} chars]`
        return `Connector "${hit.name}" (${hit.id})${res.cached ? ', cached' : ', fresh'}:\\n${out}`
      },
    },
  ]
}
