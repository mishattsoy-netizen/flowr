/**
 * "What the user is looking at" descriptor sent with every app chat turn.
 * Carries only ids/kind/title/path of the open workspace (active item + open tabs) — never content;
 * the agent reads the actual page/note with read_page / read_content before acting on it.
 */
export interface ViewContextTab {
  kind: string
  id: string
  title?: string
  active?: boolean
}

export interface ViewContext {
  kind:
    | 'note'
    | 'canvas'
    | 'page'
    | 'interactive'
    | 'browser'
    | 'tasks'
    | 'memory'
    | 'skills-plugins'
    | 'home'
    | 'folder'
    | 'file'
    | 'skill'
    | 'chat'
  id?: string
  title?: string
  path?: string
  url?: string
  /** split view = chat + workspace side by side; single = one pane. */
  mode?: 'split' | 'single'
  /** Open document/chat tabs (workspace awareness for implicit references). */
  tabs?: ViewContextTab[]
  /** True when the chat pane itself has focus (active item is still the workspace side). */
  chatFocused?: boolean
}

function kindLabel(tab: ViewContextTab): string {
  if (tab.kind === 'note') return `note "${tab.title || 'Untitled'}"`
  if (tab.kind === 'canvas') return `canvas "${tab.title || 'Untitled'}"`
  if (tab.kind === 'page' || tab.kind === 'interactive') return `Interactive Page "${tab.title || 'Untitled'}"`
  if (tab.kind === 'chat') return tab.title ? `chat "${tab.title}"` : 'chat'
  return `${tab.kind}${tab.title ? ` "${tab.title}"` : ''}`
}

/**
 * System-prompt workspace block: names the active item, the open tabs and the rules for implicit
 * references ("it", "this button", "expand it", "send me this", "summarize it", …).
 */
export function describeViewRow(v?: ViewContext | null): string | null {
  if (!v || !v.kind) return null
  const id = v.id ? ` id ${v.id}` : ''
  const path = v.path ? ` · ${v.path}` : ''
  const title = v.title ? ` "${v.title}"` : ''
  const mode = v.mode ? ` (${v.mode === 'split' ? 'split view — chat + workspace pane' : 'single view'})` : ''
  let active: string | null = null
  switch (v.kind) {
    case 'note':
      active = `note${title}${id}${path}`
      break
    case 'canvas':
      active = `canvas${title}${id}${path}`
      break
    case 'page':
    case 'interactive':
      active = `Interactive Page${title}${id}${path}`
      break
    case 'browser':
      active = `browser page ${v.url || '(url unknown)'}`
      break
    case 'tasks':
      active = 'the Tasks board (list_tasks / create_task / update_tasks)'
      break
    case 'memory':
      active = 'the Memory page (brain_context / brain_* tools)'
      break
    case 'skills-plugins':
      active = 'the Plugins/Skills page (read_skill, create_skill, update_skill)'
      break
    case 'home':
      active = 'the Home dashboard'
      break
    case 'folder':
      active = `folder${title}${id}`
      break
    case 'file':
      active = `file ${v.id || '(unknown)'} in the file viewer`
      break
    case 'skill':
      active = `skill${title}${id} in the viewer`
      break
    case 'chat':
      active = null
      break
    default:
      active = v.id ? `page${title}${id}` : null
  }
  const tabBits = (v.tabs ?? [])
    .filter((t) => t.kind !== 'chat')
    .slice(0, 8)
    .map((t) => `${kindLabel(t)}${t.active ? ' (active)' : ''}`)
  const chatTab = (v.tabs ?? []).find((t) => t.kind === 'chat')
  // Chat-only with no documents open → nothing to describe (avoid noise in the prompt).
  if (!active && tabBits.length === 0) return null
  // Single-view chat is never an "open workspace": there is no workspace pane beside it, so the
  // agent must not be told that a background tab is what the user is looking at.
  if (!active && v.mode !== 'split') return null
  const lines: string[] = ['## Open workspace (what the user is looking at right now)']
  if (v.mode) lines.push(`- Mode: ${v.mode === 'split' ? 'split view (chat pane + workspace pane)' : 'single view'}${v.chatFocused ? '; focus is in the chat box' : ''}.`)
  if (active) lines.push(`- Active item: ${active}${mode}.`)
  if (tabBits.length) lines.push(`- Open tabs: ${tabBits.join(' · ')}${chatTab ? ' · chat' : ''}.`)
  else if (chatTab) lines.push('- Open tabs: chat only.')
  lines.push(
    '- IMPLICIT REFERENCES: when the user says "it", "this", "this one", "this button", "expand it", "explain it", "summarize it", "send me this", "change this", or gives a correction without naming a target, they mean the ACTIVE item above (or the note/page open in the workspace pane). ' +
      'Do NOT ask which one and do not create a new widget/note/page — FIRST inspect it (read_page for Interactive Pages with id/path; read_content / list_content for notes; get_content for other content), then answer or edit that same item in place: update_page with edits:[{find,replace}] for pages, update_content for notes. ' +
      'For "send me this" (e.g. to Telegram) deliver the active item: export it to a file (export_document for a PDF if it is a document/note, or create_page export) then telegram_send_file with that vault path, or telegram_send with a compact summary and the item title. ' +
      'Only if the active item is the chat/Home/Tasks with nothing open, fall back to the conversation. Reply in one short sentence naming the item you changed or summarised.',
  )
  return lines.join('\n')
}
