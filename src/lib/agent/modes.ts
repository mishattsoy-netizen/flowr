/**
 * Session modes are real agent modes (locked per chat), separate from the display skin.
 * Chat = vault/notes/pages/widgets assistant; Code = project coding agent with shell/files.
 */

export type AgentSessionMode = 'chat' | 'code'

export function normalizeSessionMode(value: unknown): AgentSessionMode {
  return value === 'code' ? 'code' : 'chat'
}

export function sessionModeFromChat(chat: { session_mode?: string | null } | null | undefined, bodyMode?: unknown): AgentSessionMode {
  // Existing chat metadata wins and is immutable; an empty/new chat uses the requested mode.
  if (chat) return normalizeSessionMode(chat.session_mode)
  return normalizeSessionMode(bodyMode)
}

/** Tools exposed directly to the model in each mode (plus tool_search / tool_describe). */
export const CHAT_CORE_TOOLS: readonly string[] = [
  'list_content',
  'search_content',
  'read_content',
  'create_content',
  'update_content',
  'read_skill',
  'render_widget',
  'page_kit',
  'create_page',
  'read_page',
  'update_page',
  'web_search',
  'web_extract',
  'ask_user',
  'update_plan',
  'set_chat_title',
  'open_in_split',
  'workspace_state',
]

export const CODE_CORE_TOOLS: readonly string[] = [
  'read_file',
  'search_files',
  'write_file',
  'edit_file',
  'list_files',
  'run_command',
  'list_processes',
  'stop_process',
  'update_plan',
  'ask_user',
  'set_chat_title',
  'web_search',
  'web_extract',
  'workspace_state',
]

export const META_TOOL_NAMES = ['tool_search', 'tool_describe'] as const

/** Tools never even offered in Chat mode (shell is a Code-mode capability). */
export const CHAT_EXCLUDED_TOOLS: readonly string[] = ['run_command', 'list_processes', 'stop_process']

export const CORE_TOOL_TARGET = 21

export function coreToolNamesForMode(mode: AgentSessionMode): Set<string> {
  return new Set([...(mode === 'code' ? CODE_CORE_TOOLS : CHAT_CORE_TOOLS), 'request_capability'])
}
