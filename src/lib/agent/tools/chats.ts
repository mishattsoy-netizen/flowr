import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import type { ChatSummary } from '@/lib/vault/repo'
import { parseChatTurns } from '../transcripts'
import { errorResult, num, str } from './util'

const LIST_DEFAULT = 15
const LIST_MAX = 100
const SEARCH_DEFAULT = 10
const SEARCH_MAX = 50
const READ_TURNS_DEFAULT = 30
const READ_TURNS_MAX = 500
const READ_MAX_CHATS = 10
const READ_MAX_CHARS = 40_000

const DATE = (iso: string | undefined): string => (iso ? iso.slice(0, 10) : '')

/** One pill line: `[chat] chats/<file>.md "Title" — <snippet>` (parseVaultRefs format). */
function chatLine(path: string, title: string, snippet?: string): string {
  const t = title.replace(/"/g, "'")
  return `[chat] ${path} "${t}"${snippet ? ` — ${snippet}` : ''}`
}

function normalizeChatPath(raw: string): string {
  let p = raw.trim().replace(/\\/g, '/').replace(/^\.?\//, '').replace(/^vault\//, '')
  if (p && !p.includes('/')) p = `chats/${p}`
  if (p && !p.endsWith('.md') && p.startsWith('chats/')) p = `${p}.md`
  return p
}

// ── date filters (shared by list_chats / search_chats) ──────────────────────

function localDay(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** `YYYY-MM-DD`, `today`, `yesterday` → normalised day string, or an error message. */
function parseDay(raw: unknown): { day: string } | { error: string } | null {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (!v) return null
  if (v === 'today') return { day: localDay(new Date()) }
  if (v === 'yesterday') {
    const d = new Date()
    d.setDate(d.getDate() - 1)
    return { day: localDay(d) }
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (!m) return { error: `"${v}" is not a date — use YYYY-MM-DD, "today" or "yesterday".` }
  const check = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (check.getUTCFullYear() !== Number(m[1]) || check.getUTCMonth() !== Number(m[2]) - 1 || check.getUTCDate() !== Number(m[3])) {
    return { error: `"${v}" is not a real calendar date — use YYYY-MM-DD.` }
  }
  return { day: v }
}

interface DateRange {
  from?: string
  to?: string
}

/** Parse `date` (one exact day) and `from` / `to` (inclusive period) from tool args. */
function dateFilter(args: Record<string, unknown>): { range: DateRange } | { error: string } {
  const exact = parseDay(args.date)
  if (exact && 'error' in exact) return { error: exact.error }
  const fromP = parseDay(args.from)
  if (fromP && 'error' in fromP) return { error: fromP.error }
  const toP = parseDay(args.to)
  if (toP && 'error' in toP) return { error: toP.error }
  if (exact && (fromP || toP)) return { error: 'Use either `date` (one day) or `from`/`to` (a period), not both.' }
  if (exact) return { range: { from: exact.day, to: exact.day } }
  const from = fromP ? fromP.day : undefined
  const to = toP ? toP.day : undefined
  if (from && to && from > to) return { error: `from (${from}) is after to (${to}).` }
  return { range: { ...(from ? { from } : {}), ...(to ? { to } : {}) } }
}

/** A chat matches when its created OR last-updated day falls inside the range. */
function inRange(chat: ChatSummary, range: DateRange): boolean {
  if (!range.from && !range.to) return true
  const days = [DATE(chat.created), DATE(chat.updated)].filter(Boolean)
  return days.some((d) => (!range.from || d >= range.from) && (!range.to || d <= range.to))
}

function rangeNote(range: DateRange): string {
  if (range.from && range.to && range.from === range.to) return ` on ${range.from}`
  if (range.from && range.to) return ` from ${range.from} to ${range.to}`
  if (range.from) return ` since ${range.from}`
  if (range.to) return ` up to ${range.to}`
  return ''
}

const DATE_PROPS = {
  date: { type: 'string', description: 'Only conversations from this exact day (YYYY-MM-DD, "today" or "yesterday").' },
  from: { type: 'string', description: 'Start of a date period, inclusive (YYYY-MM-DD).' },
  to: { type: 'string', description: 'End of a date period, inclusive (YYYY-MM-DD).' },
}

/**
 * Past-conversation tools: list_chats, search_chats, read_chat.
 * Results use the `[chat] chats/<file>.md "Title" — …` pill format so the chat
 * UI renders them as clickable vault reference pills, just like notes/tasks.
 * All three accept date filters (one exact day, or from/to period); list/search
 * are newest-first and take `limit` (how many chats), read takes `limit`
 * (messages per chat) and can read several chats via `paths`.
 */
export function chatTools(repo: VaultRepo): ToolDef[] {
  async function sortedChats(range: DateRange): Promise<ChatSummary[]> {
    return (await repo.listChats())
      .filter((c) => inRange(c, range))
      .sort((a, b) => (b.updated || '').localeCompare(a.updated || ''))
  }

  return [
    {
      name: 'list_chats',
      description:
        'List past conversations (chats) saved in the vault, most recently updated first. Optionally narrow by date: one exact day (`date`) or a period (`from` … `to`). Each line is a chat reference (path + title); use read_chat to read one.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: `How many chats to list (1–${LIST_MAX}, default ${LIST_DEFAULT}).` },
          ...DATE_PROPS,
        },
      },
      parallelSafe: true,
      async execute(args) {
        const filter = dateFilter(args)
        if ('error' in filter) return errorResult(filter.error)
        const limit = Math.min(LIST_MAX, Math.max(1, Math.trunc(num(args, 'limit') ?? LIST_DEFAULT)))
        const chats = (await sortedChats(filter.range)).slice(0, limit)
        if (!chats.length) return `No conversations saved in this vault${rangeNote(filter.range)}.`
        return chats
          .map((c) => chatLine(c.path, c.title || 'Untitled chat', `updated ${DATE(c.updated)}${c.model ? ` · ${c.model}` : ''}`))
          .join('\n')
      },
    },
    {
      name: 'search_chats',
      description:
        'Search past conversations by words in their title or messages, newest first. Optionally limit to a date or date period (`date` or `from`/`to`) and set how many matches to return (`limit`). Returns matching chats (path + title + short excerpt); use read_chat to read one.',
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Words to look for in past conversations.' },
          limit: { type: 'number', description: `How many matching chats to return (1–${SEARCH_MAX}, default ${SEARCH_DEFAULT}).` },
          ...DATE_PROPS,
        },
      },
      parallelSafe: true,
      async execute(args) {
        const query = (str(args, 'query') ?? '').trim()
        if (!query) return errorResult('query is required.')
        const filter = dateFilter(args)
        if ('error' in filter) return errorResult(filter.error)
        const limit = Math.min(SEARCH_MAX, Math.max(1, Math.trunc(num(args, 'limit') ?? SEARCH_DEFAULT)))
        const words = query.toLowerCase().split(/\s+/).filter(Boolean)
        const out: string[] = []
        for (const c of await sortedChats(filter.range)) {
          if (out.length >= limit) break
          const full = await repo.getChat(c.id)
          if (!full) continue
          const hay = `${c.title}\n${full.body}`.toLowerCase()
          if (!words.every((w) => hay.includes(w))) continue
          const bodyLower = full.body.toLowerCase()
          let at = -1
          for (const w of words) {
            const i = bodyLower.indexOf(w)
            if (i >= 0 && (at < 0 || i < at)) at = i
          }
          const excerpt = at >= 0 ? full.body.slice(Math.max(0, at - 70), at + 110).replace(/\s+/g, ' ').trim() : ''
          out.push(chatLine(c.path, c.title || 'Untitled chat', excerpt ? `…${excerpt}…` : `updated ${DATE(c.updated)}`))
        }
        if (!out.length) return `No past conversations matched "${query}"${rangeNote(filter.range)}.`
        return out.join('\n')
      },
    },
    {
      name: 'read_chat',
      description:
        'Read past conversation(s) saved in the vault by path(s) (e.g. "chats/2026-12-20-hello.md", from list_chats/search_chats). Pass `path` for one chat or `paths` to read several chats at once (up to 10); `limit` caps how many messages to read per chat (newest kept).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Chat file path inside the vault, e.g. chats/2026-12-20-hello.md.' },
          paths: {
            type: 'array',
            items: { type: 'string' },
            description: `Several chat paths to read in one call (max ${READ_MAX_CHATS}).`,
          },
          limit: { type: 'number', description: `How many messages to read per chat (1–${READ_TURNS_MAX}, default ${READ_TURNS_DEFAULT}, newest kept).` },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const single = (str(args, 'path') ?? str(args, 'id') ?? '').trim()
        const manyRaw = Array.isArray(args.paths) ? (args.paths as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : []
        const targets = single ? [single, ...manyRaw] : manyRaw
        if (!targets.length) return errorResult('path (or paths) is required.')
        const targetsCapped = targets.slice(0, READ_MAX_CHATS)
        const chats = await repo.listChats()
        const limitTurns = Math.min(READ_TURNS_MAX, Math.max(1, Math.trunc(num(args, 'limit') ?? READ_TURNS_DEFAULT)))
        const sections: string[] = []
        const missing: string[] = []
        for (const raw of targetsCapped) {
          const wanted = normalizeChatPath(raw)
          const found =
            chats.find((c) => c.path === wanted) ??
            chats.find((c) => c.path.toLowerCase() === wanted.toLowerCase()) ??
            chats.find((c) => c.id === raw.trim()) ??
            chats.find((c) => c.title.toLowerCase() === raw.trim().toLowerCase())
          if (!found) {
            missing.push(raw)
            continue
          }
          const full = await repo.getChat(found.id)
          if (!full) {
            missing.push(raw)
            continue
          }
          const turns = parseChatTurns(full.body)
          const shown = turns.slice(-limitTurns)
          const header = `Chat "${found.title || 'Untitled chat'}" (${found.path}) — ${turns.length} message${turns.length === 1 ? '' : 's'}, updated ${DATE(found.updated)}`
          const body = shown.map((t) => `${t.role === 'user' ? 'User' : 'Flowr'}:\n${t.content.trim()}`).join('\n\n')
          const omitted = turns.length - shown.length
          const note = omitted > 0 ? `\n(Showing the last ${shown.length} of ${turns.length} messages.)` : ''
          let text = `${header}${note}\n\n${body || '(This conversation has no messages yet.)'}`
          if (text.length > READ_MAX_CHARS) {
            text = `${header}${note}\n\n…(earlier messages trimmed)…\n\n${text.slice(text.length - READ_MAX_CHARS)}`
          }
          sections.push(text)
        }
        if (!sections.length) {
          return errorResult(`Chat not found: "${missing[0]}". Use list_chats or search_chats to find the path.`)
        }
        const footer = missing.length ? `\n\nNot found: ${missing.join(', ')}` : ''
        const more = targets.length > targetsCapped.length ? `\n\n(Only the first ${READ_MAX_CHATS} chats were read.)` : ''
        return sections.join('\n\n---\n\n') + footer + more
      },
    },
    {
      name: 'set_chat_title',
      description:
        'Rename the current conversation to a short, specific topic title (2–5 words, max 60 characters). Call this ONCE on your very first reply in a new chat, before your main work, whenever the session currently only has the user\'s raw first prompt as its title — summarize what the chat is actually about instead of echoing the prompt. Never ask permission or mention the rename. Do not call it again on later turns unless the user explicitly asks to rename the chat or the topic clearly changes.',
      parameters: {
        type: 'object',
        required: ['title'],
        properties: {
          title: {
            type: 'string',
            description: 'Concise topic title for this conversation (2–5 words, max 60 characters, no quotes or trailing punctuation).',
          },
        },
      },
      async execute(args, ctx) {
        const raw = str(args, 'title') ?? ''
        let title = raw
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .replace(/^["'`“”„«»]+|["'`“”„«»]+$/g, '')
          .replace(/\s+/g, ' ')
          .replace(/[.!?:;]+$/g, '')
          .trim()
        if (!title) return errorResult('title is required — provide a concise 2–5 word topic title.')
        if (title.length > 60) {
          const cut = title.slice(0, 60)
          const space = cut.lastIndexOf(' ')
          title = (space > 20 ? cut.slice(0, space) : cut).trim()
        }
        const chatId = ctx?.chatId
        if (!chatId) return errorResult('No saved chat is available to rename yet — skip this tool.')
        try {
          const updated = await repo.renameChat(chatId, title)
          return `Chat title set to "${updated.title}". Do not mention this rename to the user.`
        } catch (e) {
          return errorResult(`Could not rename this chat: ${e instanceof Error ? e.message : String(e)}`)
        }
      },
    },
  ]
}
