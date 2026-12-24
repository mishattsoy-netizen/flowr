/** Lightweight "what the user is looking at" descriptor (5m.7c0). Only ids/kind/url — never content. */
export interface ViewContext {
  kind:
    | 'note'
    | 'canvas'
    | 'interactive'
    | 'browser'
    | 'tasks'
    | 'memory'
    | 'skills-plugins'
    | 'home'
    | 'workspace'
    | 'folder'
    | 'file'
    | 'skill'
    | 'chat'
    | 'page'
  id?: string
  title?: string
  url?: string
}

/** One system-prompt row telling the agent what page the user is viewing (id only, not content). */
export function describeViewRow(v?: ViewContext | null): string | null {
  if (!v || !v.kind) return null
  const id = v.id ? ` ${v.id}` : ''
  switch (v.kind) {
    case 'note':
      return `- Current view: the user is looking at note${id} (you only get its id — call read_content / update_content when the request touches it, otherwise ignore).`
    case 'canvas':
      return `- Current view: the user is looking at canvas${id} (you only get its id — use read_content when needed, otherwise ignore).`
    case 'interactive':
      return `- Current view: the user is looking at interactive page${id} (id only — inspect it when relevant).`
    case 'browser':
      return `- Current view: the user is looking at browser page ${v.url || '(url unknown)'}.`
    case 'tasks':
      return '- Current view: the user is looking at the Tasks kanban board (list_tasks / create_task / update_tasks are available if the request is about tasks).'
    case 'memory':
      return '- Current view: the user is looking at the Memory page (memories + brain graph; use brain_context to read the graph and brain_add_node / brain_update_node / brain_link / brain_remove_node to change it).'
    case 'skills-plugins':
      return '- Current view: the user is looking at the Plugins/Skills page (installed skills are instructions/workflows: read with read_skill, edit with create_skill / update_skill / delete_skill).'
    case 'home':
      return '- Current view: the user is looking at the Home dashboard.'
    case 'workspace':
      return `- Current view: the user is looking at the workspace dashboard${id} (overview of a workspace).`
    case 'folder':
      return `- Current view: the user is looking at folder${id}.`
    case 'file':
      return `- Current view: the user is looking at file ${v.id || '(unknown)'} in the file viewer.`
    case 'skill':
      return `- Current view: the user is reading skill${id} in the viewer.`
    case 'chat':
      return null
    default:
      return id ? `- Current view: the user is looking at page${id}.` : null
  }
}
