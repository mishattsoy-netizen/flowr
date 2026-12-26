import type { ToolDef } from '../engine'
import { describeViewRow } from '../viewContext'
import { getChatViewContext } from '../workspaceState'

/** Refresh the user's current workspace view (active note/page + tabs) mid-turn. */
export function workspaceTools(): ToolDef[] {
  return [
    {
      name: 'workspace_state',
      description:
        'Return what the user is looking at right now in the Flowr app: the active note / Interactive Page (kind, id, title, path), split mode and the open tabs. The same block is already in your system prompt on every turn; call this only when you need to refresh it (e.g. after the user may have switched views while you were working, or before a follow-up edit).',
      parameters: { type: 'object', properties: {} },
      parallelSafe: true,
      async execute(_args, ctx) {
        const v = ctx.chatId ? getChatViewContext(ctx.chatId) : null
        if (!v || !v.kind) {
          return 'No workspace context available (unknown chat, or the user is chatting from outside the Flowr app such as Telegram).'
        }
        const active = v.kind !== 'chat' ? { kind: v.kind, id: v.id ?? null, title: v.title ?? null, ...(v.path ? { path: v.path } : {}) } : null
        const json = JSON.stringify({ active, mode: v.mode ?? null, chatFocused: !!v.chatFocused, tabs: v.tabs ?? [] })
        const row = describeViewRow(v)
        return row ? `${json}\n\n${row}` : json
      },
    },
  ]
}
