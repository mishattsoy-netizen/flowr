/**
 * Human-friendly labels for agent tool calls (task 5.9b — steps redesign).
 * Pure module: used by the agent loop (live status text) and the chat UI (step list).
 */

type Args = Record<string, unknown>

function asArgs(args: unknown): Args {
  if (typeof args === 'string') {
    try {
      const parsed = JSON.parse(args) as unknown
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Args) : {}
    } catch {
      return {}
    }
  }
  return args && typeof args === 'object' && !Array.isArray(args) ? (args as Args) : {}
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/** Clip to a word boundary (never cut a word in half); no ellipsis — callers add `…` for status. */
function clip(s: string, max = 44): string {
  const one = s.replace(/\s+/g, ' ').trim()
  if (one.length <= max) return one
  const cut = one.slice(0, max)
  const at = cut.lastIndexOf(' ')
  return (at >= Math.min(12, Math.floor(max * 0.5)) ? cut.slice(0, at) : cut).trim()
}

export function urlHost(url: string): string {
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`)
    return u.host.replace(/^www\./, '')
  } catch {
    return clip(url, 32)
  }
}

function urlLabel(url: string): string {
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`)
    const path = u.pathname && u.pathname !== '/' ? u.pathname : ''
    return clip(`${u.host.replace(/^www\./, '')}${path}`, 52)
  } catch {
    return clip(url, 44)
  }
}

function fileName(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.length ? parts[parts.length - 1].replace(/\.md$/, '') : path
}

/** Present-tense status line shown while a step runs. */
export function toolStatusLabel(name: string, args?: unknown): string {
  const label = toolStatusCore(name, args)
  return label.endsWith('…') ? label : `${label}…`
}

function toolStatusCore(name: string, args?: unknown): string {
  const a = asArgs(args)
  switch (name) {
    case 'web_search': {
      const q = clip(str(a.query), 32)
      return q ? `Searching the web for “${q}”` : 'Searching the web'
    }
    case 'web_extract': {
      const u = str(a.url)
      return u ? `Reading ${urlHost(u)}` : 'Reading a page'
    }
    case 'list_chats':
      return 'Listing past chats'
    case 'search_chats': {
      const q = clip(str(a.query), 32)
      return q ? `Searching past chats for “${q}”` : 'Searching past chats'
    }
    case 'read_chat': {
      const p = str(a.path) || str(a.id)
      return p ? `Reading chat ${fileName(p)}` : 'Reading a past chat'
    }
    case 'set_chat_title': {
      const t = clip(str(a.title), 32)
      return t ? `Naming this chat “${t}”` : 'Naming this chat'
    }
    case 'list_content':
      return 'Listing the vault'
    case 'search_content': {
      const q = clip(str(a.query), 32)
      return q ? `Searching notes for “${q}”` : 'Searching notes'
    }
    case 'read_content': {
      const p = str(a.path) || str(a.id)
      return p ? `Reading ${p.includes('/') ? fileName(p) : p}` : 'Reading a note'
    }
    case 'read_skill': {
      const s = clip(str(a.name), 32)
      return s ? `Reading skill “${s}”` : 'Reading a skill'
    }
    case 'create_skill': {
      const s = clip(str(a.name), 32)
      return s ? `Creating skill “${s}”` : 'Creating a skill'
    }
    case 'update_skill': {
      const s = clip(str(a.name), 32)
      return s ? `Updating skill “${s}”` : 'Updating a skill'
    }
    case 'delete_skill': {
      const s = clip(str(a.name), 32)
      return s ? `Preparing to remove skill “${s}”` : 'Preparing skill removal'
    }
    case 'vault_audit':
      return 'Checking vault health'
    case 'vault_tidy':
      return 'Tidying the vault'
    case 'vault_list':
      return 'Checking vaults'
    case 'vault_inspect': {
      const p = clip(str(a.path), 40)
      return p ? `Inspecting ${p}` : 'Inspecting a folder'
    }
    case 'vault_create': {
      const p = clip(str(a.path), 40)
      return p ? `Preparing vault ${p}` : 'Preparing a new vault'
    }
    case 'vault_add': {
      const p = clip(str(a.path), 40)
      return p ? `Adding vault ${p}` : 'Adding a vault'
    }
    case 'vault_copy': {
      const from = clip(str(a.from), 24)
      return from ? `Copying vault ${from}` : 'Copying a vault'
    }
    case 'vault_import': {
      const from = clip(str(a.from), 24)
      return from ? `Importing ${from}` : 'Importing a library'
    }
    case 'flowr_health':
      return 'Checking Flowr health'
    case 'flowr_repair': {
      const act = clip(str(a.action), 32)
      return act ? `Running Flowr repair: ${act}` : 'Running a Flowr repair'
    }
    case 'list_profiles':
      return 'Checking profiles'
    case 'read_profile': {
      const s = clip(str(a.name), 32)
      return s ? `Reading profile “${s}”` : 'Reading a profile'
    }
    case 'create_profile': {
      const s = clip(str(a.name), 32)
      return s ? `Creating profile “${s}”` : 'Creating a profile'
    }
    case 'update_profile': {
      const s = clip(str(a.name), 32)
      return s ? `Updating profile “${s}”` : 'Updating a profile'
    }
    case 'archive_profile': {
      const s = clip(str(a.name), 32)
      return a.restore === true ? (s ? `Restoring profile “${s}”` : 'Restoring a profile') : s ? `Archiving profile “${s}”` : 'Archiving a profile'
    }
    case 'list_design_systems':
      return 'Checking design systems'
    case 'read_design_system': {
      const s = clip(str(a.name), 32)
      return s ? `Reading design system “${s}”` : 'Reading a design system'
    }
    case 'create_design_system': {
      const s = clip(str(a.slug) || str(a.name), 32)
      return s ? `Creating design system “${s}”` : 'Creating a design system'
    }
    case 'update_design_system': {
      const s = clip(str(a.slug), 32)
      return s ? `Updating design system “${s}”` : 'Updating a design system'
    }
    case 'delete_design_system': {
      const s = clip(str(a.slug), 32)
      return s ? `Preparing to remove design system “${s}”` : 'Preparing design system removal'
    }
    case 'create_content': {
      const t = clip(str(a.title), 32)
      return t ? `Writing “${t}”` : 'Writing a note'
    }
    case 'update_content': {
      const p = str(a.path) || str(a.id)
      return p ? `Editing ${p.includes('/') ? fileName(p) : p}` : 'Editing a note'
    }
    case 'list_tasks':
      return 'Listing tasks'
    case 'create_task': {
      const t = clip(str(a.title), 32)
      return t ? `Creating task “${t}”` : 'Creating a task'
    }
    case 'update_task': {
      const t = clip(str(a.title) || str(a.task), 32)
      return t ? `Updating task “${t}”` : 'Updating a task'
    }
    case 'brain_context':
      return 'Looking into memory'
    case 'brain_add_node':
    case 'brain_update_node':
    case 'brain_link':
      return 'Updating the brain'
    case 'brain_remove_node':
      return 'Preparing deletion'
    case 'update_tasks': {
      const n = Array.isArray(a.tasks) ? a.tasks.length : 0
      return n ? `Updating ${n} task${n === 1 ? '' : 's'}` : 'Updating tasks'
    }
    case 'delete_vault_items':
      return 'Preparing deletion'
    case 'delete_confirmed':
    case 'delete_completed':
      return 'Deleting files'
    case 'list_assets':
      return 'Looking through chat assets'
    case 'list_vault_assets': {
      const q = clip(str(a.query), 32)
      return q ? `Checking vault assets for “${q}”` : 'Checking vault assets'
    }
    case 'copy_asset': {
      const d = str(a.dest)
      return d ? `Copying to ${fileName(d)}` : 'Copying an asset'
    }
    case 'search_assets': {
      const q = clip(str(a.query), 32)
      return q ? `Searching chat assets for “${q}”` : 'Searching chat assets'
    }
    case 'attach_asset': {
      const p = str(a.path) || str(a.id)
      return p ? `Attaching ${p.includes('/') ? fileName(p) : 'a saved file'}` : 'Attaching a saved file'
    }
    case 'media_transcribe': {
      const u = str(a.url)
      const id = str(a.attachment_id)
      if (u) return `Transcribing ${urlHost(u)}`
      return id ? 'Transcribing audio locally' : 'Transcribing media'
    }
    case 'read_attachment':
      return 'Reading an attachment'
    case 'view_attachment':
      return 'Inspecting an attachment'
    case 'read_file': {
      const p = str(a.path)
      return p ? `Reading ${fileName(p)}` : 'Reading a file'
    }
    case 'write_file': {
      const p = str(a.path)
      return p ? `Writing ${fileName(p)}` : 'Writing a file'
    }
    case 'edit_file': {
      const p = str(a.path)
      return p ? `Editing ${fileName(p)}` : 'Editing a file'
    }
    case 'list_files':
      return 'Listing files'
    case 'export_document': {
      const fmt = str(a.format).toUpperCase()
      return fmt ? `Creating ${fmt === 'PPTX' ? 'slides' : fmt} document` : 'Creating a document'
    }
    case 'open_in_split': {
      const t = str(a.path) || str(a.name) || str(a.title) || str(a.url)
      const what = t ? (str(a.url) ? urlHost(str(a.url)) : str(a.title) || fileName(t)) : ''
      return what ? `Opening ${what}` : 'Opening the side pane'
    }
    case 'close_split':
      return 'Closing the side pane'
    case 'set_split':
      return 'Adjusting the split view'
    case 'list_processes':
      return 'Checking background jobs'
    case 'stop_process':
      return 'Stopping a background job'
    case 'request_capability':
      return 'Checking agent capabilities'
    case 'ask_user':
      return 'Asking you a question'
    case 'update_plan':
      return 'Updating the plan'
    case 'render_widget': {
      const t = str(a.title).replace(/_/g, ' ').trim()
      return t ? `Building widget ${clip(t, 40)}` : 'Building widget'
    }
    case 'create_page': {
      const t = str(a.title)
      return t ? `Creating page ${clip(t, 40)}` : 'Creating a page'
    }
    case 'update_page':
      return 'Updating a page'
    case 'read_page':
      return 'Reading a page'
    case 'list_pages':
      return 'Listing pages'
    case 'telegram_send':
      return 'Sending a Telegram message'
    case 'telegram_send_file': {
      const t = str(a.path)
      return t ? `Sending ${clip(t, 36)} to Telegram` : 'Sending a file to Telegram'
    }
    case 'workspace_state':
      return 'Checking the open workspace'
    case 'present_choices':
      return 'Preparing options'
    case 'page_kit':
      return 'Choosing a page style'
    case 'connector_fetch': {
      const t = str(a.id)
      return t ? `Reading connector ${clip(t, 36)}` : 'Reading a connector'
    }
    case 'run_command': {
      const d = clip(str(a.description).replace(/[.!?]+$/, ''), 56)
      if (d) return d
      const c = clip(str(a.command), 40)
      return c ? `Running ${c}` : 'Running a command'
    }
    default:
      return `Running ${name}`
  }
}

/** Past-tense step title (expansion of the step list). */
export function toolTitle(name: string, args?: unknown): string {
  const a = asArgs(args)
  switch (name) {
    case 'web_search':
      return 'Searched the web'
    case 'web_extract':
      return 'Read a page'
    case 'list_chats':
      return 'Listed past chats'
    case 'search_chats':
      return 'Searched past chats'
    case 'read_chat':
      return 'Read a past chat'
    case 'set_chat_title':
      return 'Named this chat'
    case 'list_content':
      return 'Listed the vault'
    case 'request_capability':
      return 'Checked agent capabilities'
    case 'ask_user':
      return 'Asked you questions'
    case 'update_plan':
      return 'Updated the plan'
    case 'render_widget':
      return 'Built a widget'
    case 'create_page':
      return 'Created a page'
    case 'update_page':
      return 'Updated a page'
    case 'read_page':
      return 'Read a page'
    case 'list_pages':
      return 'Listed pages'
    case 'telegram_send':
      return 'Sent a Telegram message'
    case 'telegram_send_file':
      return 'Sent a file to Telegram'
    case 'workspace_state':
      return 'Checked the open workspace'
    case 'present_choices':
      return 'Presented options'
    case 'page_kit':
      return 'Chose a page style'
    case 'connector_fetch':
      return 'Read a connector'
    case 'run_command':
      return 'Ran a command'
    case 'read_file':
      return 'Read a file'
    case 'write_file':
      return 'Wrote a file'
    case 'edit_file':
      return 'Edited a file'
    case 'list_files':
      return 'Listed files'
    case 'export_document': {
      const fmt = str(a.format).toUpperCase()
      return fmt ? `Created a ${fmt === 'PPTX' ? 'presentation' : fmt} file` : 'Created a document'
    }
    case 'open_in_split':
      return 'Opened in the side pane'
    case 'close_split':
      return 'Closed the side pane'
    case 'set_split':
      return 'Changed the split view'
    case 'list_processes':
      return 'Listed background jobs'
    case 'stop_process':
      return 'Stopped a background job'
    case 'search_content':
      return 'Searched notes'
    case 'read_content':
      return 'Read a note'
    case 'read_skill':
      return 'Read a skill'
    case 'create_skill':
      return 'Created a skill'
    case 'update_skill':
      return 'Updated a skill'
    case 'delete_skill':
      return 'Requested skill removal'
    case 'vault_audit':
      return 'Checked vault health'
    case 'vault_tidy':
      return 'Tidied the vault'
    case 'vault_list':
      return 'Listed vaults'
    case 'vault_inspect':
      return 'Inspected a folder'
    case 'vault_create':
      return 'Created a vault'
    case 'vault_add':
      return 'Added a vault'
    case 'vault_copy':
      return 'Copied a vault'
    case 'vault_import':
      return 'Imported a library'
    case 'flowr_health':
      return 'Checked Flowr health'
    case 'flowr_repair':
      return 'Ran a Flowr repair'
    case 'list_profiles':
      return 'Listed profiles'
    case 'read_profile':
      return 'Read a profile'
    case 'create_profile':
      return 'Created a profile'
    case 'update_profile':
      return 'Updated a profile'
    case 'archive_profile':
      return a.restore === true ? 'Restored a profile' : 'Archived a profile'
    case 'list_design_systems':
      return 'Listed design systems'
    case 'read_design_system':
      return 'Read a design system'
    case 'create_design_system':
      return 'Created a design system'
    case 'update_design_system':
      return 'Updated a design system'
    case 'delete_design_system':
      return 'Requested design system removal'
    case 'create_content':
      return 'Wrote a note'
    case 'update_content':
      return 'Edited a note'
    case 'list_tasks':
      return 'Listed tasks'
    case 'create_task':
      return 'Created a task'
    case 'update_task':
      return 'Updated a task'
    case 'brain_context':
      return 'Consulted memory'
    case 'brain_add_node':
      return 'Added a memory'
    case 'brain_update_node':
      return 'Updated a memory'
    case 'brain_link':
      return 'Linked memories'
    case 'brain_remove_node':
      return 'Requested memory deletion'
    case 'update_tasks':
      return 'Updated tasks'
    case 'delete_vault_items':
      return 'Requested deletion'
    case 'delete_confirmed':
      return 'Confirmed deletion'
    case 'delete_completed':
      return 'Deleted files'
    case 'list_assets':
      return 'Listed chat assets'
    case 'list_vault_assets':
      return 'Checked vault assets'
    case 'copy_asset':
      return 'Copied an asset into assets/'
    case 'search_assets':
      return 'Searched chat assets'
    case 'attach_asset':
      return 'Attached a saved file'
    case 'media_transcribe':
      return 'Transcribed media'
    case 'read_attachment':
      return 'Read an attachment'
    case 'view_attachment':
      return 'Inspected an attachment'
    default:
      return name.replace(/_/g, ' ')
  }
}

/** Short dim hint next to the step title (the useful argument, never raw JSON). */
export function toolArgHint(name: string, args?: unknown): string {
  const a = asArgs(args)
  switch (name) {
    case 'web_search':
    case 'search_content':
    case 'search_chats':
      return clip(str(a.query), 52)
    case 'read_chat':
      return clip(str(a.path) || str(a.id), 52)
    case 'set_chat_title':
      return clip(str(a.title), 52)
    case 'render_widget':
      return clip(str(a.title).replace(/_/g, ' '), 52)
    case 'web_extract':
      return urlLabel(str(a.url))
    case 'media_transcribe':
      return clip(str(a.url) || str(a.attachment_id), 52)
    case 'read_content':
    case 'update_content':
      return clip(str(a.path), 52)
    case 'read_skill':
      return clip(str(a.name), 52)
    case 'create_skill':
    case 'update_skill':
    case 'delete_skill':
      return clip(str(a.name), 52)
    case 'flowr_repair':
      return clip(str(a.action), 52)
    case 'vault_inspect':
    case 'vault_create':
    case 'vault_add':
      return clip(str(a.path), 52)
    case 'vault_copy':
    case 'vault_import':
      return clip(str(a.from), 52)
    case 'list_profiles':
    case 'read_profile':
    case 'create_profile':
    case 'update_profile':
    case 'archive_profile':
      return clip(str(a.name), 52)
    case 'create_content':
      return clip(str(a.title), 52)
    case 'create_task':
      return clip(str(a.title), 52)
    case 'update_task':
      return clip(str(a.title) || str(a.task), 52)
    case 'update_tasks': {
      const list = Array.isArray(a.tasks) ? a.tasks : []
      if (!list.length) return ''
      const first = clip(String(list[0] ?? ''), 34)
      return list.length > 1 ? `${first} +${list.length - 1}` : first
    }
    case 'delete_vault_items': {
      const n = Array.isArray(a.items) ? a.items.length : 0
      return n ? `${n} item${n === 1 ? '' : 's'}` : ''
    }
    case 'run_command':
      return clip(str(a.description) || str(a.command), 64)
    case 'read_file':
    case 'write_file':
    case 'edit_file':
    case 'list_files':
      return clip(str(a.path), 52)
    case 'open_in_split':
      return clip(str(a.path) || str(a.name) || str(a.title) || str(a.url), 52)
    case 'export_document':
      return clip(str(a.out), 52)
    case 'stop_process':
      return clip(str(a.id), 52)
    case 'update_plan': {
      const steps = Array.isArray(a.steps) ? a.steps : []
      if (!steps.length) return 'plan'
      const c = steps.filter((s) => s && typeof s === 'object' && (s as Record<string, unknown>).status === 'done').length
      return `${c}/${steps.length} done`
    }
    case 'ask_user': {
      const qs = Array.isArray(a.questions) ? a.questions : []
      const title = str(a.title)
      if (title) return clip(title, 64)
      if (qs.length === 1) {
        const q = qs[0] && typeof qs[0] === 'object' ? (qs[0] as Record<string, unknown>) : null
        return clip(str(q?.question), 64)
      }
      return qs.length ? `${qs.length} questions` : ''
    }
    case 'brain_context':
      return clip(str(a.query) || str(a.node) || str(a.label), 52)
    case 'brain_add_node':
      return clip(str(a.title) || str(a.label), 52)
    case 'brain_update_node':
      return clip(str(a.title) || str(a.label), 52)
    case 'brain_link':
      return clip(str(a.from) || str(a.source), 52)
    case 'list_vault_assets':
      return clip(str(a.query), 52)
    case 'copy_asset':
      return clip(str(a.dest), 52)
    case 'brain_remove_node':
      return clip(str(a.label), 52)
    default:
      return ''
  }
}

/** Tools whose arguments/result are only shown behind a "Raw data" toggle. */
export function showsRawData(name: string): boolean {
  return [
    'create_content',
    'update_content',
    'create_task',
    'update_task',
    'brain_add_node',
    'brain_update_node',
    'brain_link',
    'brain_remove_node',
    'read_content',
    'read_skill',
    'create_skill',
    'update_skill',
    'create_profile',
    'update_profile',
    'archive_profile',
    'list_content',
    'search_content',
    'list_tasks',
    'brain_context',
    'update_tasks',
    'read_file',
    'write_file',
    'edit_file',
    'list_files',
    'export_document',
  ].includes(name)
}

export interface ShellResultInfo {
  exitCode: number | null
  stdout: string
  stderr: string
  truncated: boolean
  timedOut: boolean
  error: string | null
}

/** Parse a run_command JSON result; returns null for non-JSON / non-shell text. */
export function parseShellResult(detail: string | null | undefined): ShellResultInfo | null {
  if (!detail || typeof detail !== 'string') return null
  const s = detail.trim()
  if (!s.startsWith('{')) return null
  try {
    const j = JSON.parse(s) as Record<string, unknown>
    const hasShape = typeof j.exit_code === 'number' || j.exit_code === null || typeof j.stdout === 'string' || typeof j.error === 'string'
    if (!hasShape) return null
    if (typeof j.stdout !== 'string' && typeof j.error !== 'string') return null
    return {
      exitCode: typeof j.exit_code === 'number' ? j.exit_code : null,
      stdout: typeof j.stdout === 'string' ? j.stdout : '',
      stderr: typeof j.stderr === 'string' ? j.stderr : '',
      truncated: j.truncated === true,
      timedOut: j.timed_out === true,
      error: typeof j.error === 'string' ? j.error : null,
    }
  } catch {
    return null
  }
}

/** Tool kinds drive the step icon. */
export type ToolKind = 'web' | 'note' | 'task' | 'brain' | 'command' | 'delete' | 'chat' | 'question' | 'plan' | 'other'
export function toolKind(name: string): ToolKind {
  if (name.startsWith('delete')) return 'delete'
  if (name === 'ask_user') return 'question'
  if (name === 'update_plan') return 'plan'
  if (name === 'render_widget' || name === 'create_page' || name === 'update_page' || name === 'read_page' || name === 'list_pages') return 'note'
  if (name === 'telegram_send' || name === 'telegram_send_file' || name === 'connector_fetch') return 'web'
  if (name === 'workspace_state' || name === 'present_choices' || name === 'page_kit') return 'note'
  if (name === 'media_transcribe') return 'web'
  if (name.startsWith('web_')) return 'web'
  if (name.startsWith('brain_')) return 'brain'
  if (name.includes('task')) return 'task'
  if (name.includes('content')) return 'note'
  if (name.includes('chat')) return 'chat'
  if (name.includes('asset') || name.includes('attachment')) return 'note'
  if (name.includes('skill')) return 'note'
  if (name.includes('design_system')) return 'note'
  if (name === 'read_file' || name === 'write_file' || name === 'edit_file' || name === 'list_files' || name === 'export_document') return 'note'
  if (name.startsWith('run_') || name.startsWith('shell') || name.startsWith('command') || name.includes('process')) return 'command'
  return 'other'
}

export type TaskStatus = 'todo' | 'in-progress' | 'done'

export interface TaskPill {
  title: string
  status: TaskStatus
}

const TASK_STATUSES: TaskStatus[] = ['todo', 'in-progress', 'done']
function asTaskStatus(v: unknown): TaskStatus | null {
  return typeof v === 'string' && (TASK_STATUSES as string[]).includes(v) ? (v as TaskStatus) : null
}

/**
 * Task rows for the step details (5.9b):
 *  - create_task / update_task → one pill from the args / result text;
 *  - list_tasks → one pill per result line (`- [ ] Title — status=todo · …`).
 */
export function taskPillsFor(name: string, args: unknown, detail?: string): TaskPill[] {
  const a = asArgs(args)
  const text = detail ?? ''
  if (name === 'create_task') {
    const title = str(a.title).trim()
    return title ? [{ title, status: asTaskStatus(a.status) ?? 'todo' }] : []
  }
  if (name === 'update_task') {
    const titleMatch = /(?:Updated|Created) task "([^"]+)"/.exec(text)
    const title = (titleMatch ? titleMatch[1] : '') || str(a.title).trim() || str(a.task).trim()
    if (!title) return []
    let status: TaskStatus | null = null
    if (a.done === true) status = 'done'
    else if (a.done === false) status = 'todo'
    if (!status) status = asTaskStatus(a.status)
    if (!status) {
      const m = /— status ([a-z-]+)\./.exec(text)
      if (m) status = asTaskStatus(m[1])
    }
    return status ? [{ title, status }] : []
  }
  if (name === 'update_tasks') {
    const out: TaskPill[] = []
    const re = /"([^"]+)" \(([a-z-]+)\)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) !== null) {
      const st = asTaskStatus(m[2])
      if (st) out.push({ title: m[1], status: st })
    }
    if (out.length) return out
    const list = Array.isArray(a.tasks) ? a.tasks.filter((x): x is string => typeof x === 'string') : []
    const fallbackStatus: TaskStatus = a.done === true ? 'done' : a.done === false ? 'todo' : asTaskStatus(a.status) ?? 'todo'
    return list.map((title) => ({ title, status: fallbackStatus }))
  }
  if (name === 'list_tasks') {
    const out: TaskPill[] = []
    for (const line of text.split(/\r?\n/)) {
      const m = /^-\s+\[[ xX]\]\s+(.*?)\s+—\s+status=([a-z-]+)/.exec(line.trim())
      if (!m) continue
      const st = asTaskStatus(m[2])
      if (st) out.push({ title: m[1], status: st })
    }
    return out
  }
  return []
}

export interface WebResultItem {
  title: string
  url: string
  snippet?: string
}

export interface WebProviderInfo {
  /** Raw provider id from the tool detail, e.g. "tavily", "ddgs", "jina-reader". */
  raw: string
  /** Human label for the step pill: provider name, or "Free" for free backends. */
  label: string
}

/** Turn a raw web tool provider id into the label shown in the step pill. */
export function webProviderLabel(raw: string): string {
  const id = raw.trim().toLowerCase()
  if (!id) return ''
  if (id === 'ddgs' || id === 'duckduckgo' || id === 'free' || id === 'local' || id === 'jina-reader' || id === 'jina') {
    return 'Free'
  }
  const named: Record<string, string> = {
    tavily: 'Tavily',
    brave: 'Brave',
    exa: 'Exa',
    firecrawl: 'Firecrawl',
    searxng: 'SearXNG',
  }
  return named[id] ?? (id.charAt(0).toUpperCase() + id.slice(1))
}

/**
 * Extract the provider from web_search / web_extract result text.
 * Search details carry `— provider: tavily` or `(provider: ddgs).`; extract details
 * carry `Provider: jina-reader` (possibly once per URL block — the first wins).
 */
export function parseWebProvider(text: string): WebProviderInfo | null {
  if (!text) return null
  const m = /\bprovider:\s*([a-z0-9_-]+)/i.exec(text)
  if (!m) return null
  const raw = m[1].toLowerCase()
  const label = webProviderLabel(raw)
  return label ? { raw, label } : null
}

/**
 * Parse the text `web_search` returns:
 *   1. Title
 *      https://url
 *      snippet (optional)
 */
export function parseSearchResults(text: string): WebResultItem[] {
  const out: WebResultItem[] = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*\d+\.\s+(.*\S)\s*$/.exec(lines[i])
    if (!m) continue
    let title = m[1]
    let url = ''
    let snippet = ''
    let j = i + 1
    for (; j < lines.length; j++) {
      const l = lines[j]
      if (!l.trim()) break
      if (/^\s*\d+\.\s+/.test(l)) break
      const t = l.trim()
      if (!url && /^https?:\/\//.test(t)) {
        url = t
      } else if (t) {
        snippet = snippet ? `${snippet} ${t}` : t
      }
    }
    // "1. Title — https://url" single-line style
    if (!url) {
      const inline = /^(.*\S)\s+[—-]\s+(https?:\/\/\S+)$/.exec(title)
      if (inline) {
        title = inline[1]
        url = inline[2]
      }
    }
    if (title) out.push({ title, url, ...(snippet ? { snippet } : {}) })
    i = j - 1
  }
  return out
}


// ── Vault references (pills) ────────────────────────────────────────────────

export type VaultRefKind = 'note' | 'task' | 'canvas' | 'folder' | 'brain' | 'skill' | 'plugin' | 'chat' | 'file' | 'design'

export interface VaultRef {
  kind: VaultRefKind
  title: string
  path?: string
  snippet?: string
  status?: TaskStatus
}

function refKind(k: string): VaultRefKind | null {
  const n = k.toLowerCase()
  if (n === 'note' || n === 'canvas' || n === 'folder' || n === 'skill' || n === 'plugin') return n
  if (n === 'brain' || n === 'memory') return 'brain'
  if (n === 'task') return 'task'
  if (n === 'chat' || n === 'conversation') return 'chat'
  if (n === 'file') return 'file'
  return null
}

function titleFromPath(p: string): string {
  const base = fileName(p)
  return base || p
}

/**
 * Parse vault listing output into pills.
 *   `[note] notes/x.md — Title`
 *   `[note] notes/x.md "Title" — snippet`
 *   `[canvas] canvases/y.excalidraw — Board`
 *   `[folder] notes/sub/`
 */
export function parseVaultRefs(text: string): VaultRef[] {
  const out: VaultRef[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const m = /^\[([a-z]+)\]\s+(\S+)(.*)$/.exec(line)
    if (!m) continue
    const kind = refKind(m[1])
    if (!kind) continue
    const path = m[2].replace(/\/+$/, '')
    const rest = m[3].trim()
    let title = ''
    let snippet: string | undefined
    const dash = rest.indexOf(' — ')
    const quoted = /^"([^"]+)"/.exec(rest)
    if (quoted) {
      title = quoted[1]
      const after = rest.slice(quoted[0].length).replace(/^\s*—\s*/, '').trim()
      snippet = after || undefined
    } else if (dash >= 0) {
      const before = rest.slice(0, dash).trim()
      const after = rest.slice(dash + 3).trim()
      if (before) {
        title = before
        snippet = after || undefined
      } else {
        title = after
      }
    } else if (rest.startsWith('—')) {
      title = rest.replace(/^—\s*/, '').trim()
    } else if (rest) {
      snippet = rest.trim()
    }
    out.push({ kind, title: title || titleFromPath(path), path, ...(snippet ? { snippet } : {}) })
  }
  return out
}

/** Parse memory/brain tool results into brain pills for the step list. */
export function brainPillsFor(name: string, args: unknown, detail?: string): VaultRef[] {
  const a = asArgs(args)
  const text = detail ?? ''
  if (name === 'brain_add_node') {
    const label = str(a.label).trim() || /^Added \w+ node "([^"]+)"/.exec(text)?.[1]?.trim() || ''
    if (!label) return []
    const rawPath = /path (\S+)\s*$/.exec(text.trim())?.[1]?.replace(/\.$/, '')
    return [{ kind: 'brain', title: label, ...(rawPath ? { path: rawPath } : {}) }]
  }
  if (name === 'brain_update_node') {
    const label =
      /^Updated brain node (b_[0-9a-z]+) "([^"]+)"/.exec(text)?.[2]?.trim() || str(a.label).trim() || ''
    if (!label) return []
    return [{ kind: 'brain', title: label }]
  }
  return []
}

/** Parse single-note results: `Created note "Title" at notes/x.md.` */
export function parseNoteResult(text: string): VaultRef | null {
  const m = /(?:Created|Updated) note "([^"]+)"(?: at (\S+)\.)?/.exec(text)
  if (!m) return null
  return { kind: 'note', title: m[1], ...(m[2] ? { path: m[2] } : {}) }
}

/** Parse every read_chat header (`Chat "Title" (chats/x.md) — …`) → chat pills (batch reads). */
export function parseChatResults(text: string): VaultRef[] {
  const out: VaultRef[] = []
  const re = /^Chat "([^"]+)" \((\S+)\)/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push({ kind: 'chat', title: m[1], path: m[2] })
  return out
}

/** Parse a read_chat result header: `Chat "Title" (chats/x.md) — …` → chat pill. */
export function parseChatResult(text: string): VaultRef | null {
  return parseChatResults(text)[0] ?? null
}

/** Word count for the live "N words" counter next to the status. */
export function countWords(text: string): number {
  const s = text.trim()
  if (!s) return 0
  return s.split(/\s+/).length
}
