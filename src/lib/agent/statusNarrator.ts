/**
 * Hierarchical activity narration for chat status rows.
 *
 * The UI shows at most a few stable host-generated labels per turn instead of every engine/tool
 * event: a first/working label derived from the user's request (or a concise tool fallback for
 * weak local models), an optional long-run label, a finalizing label, and a short final summary.
 */

export interface PromptNarration {
  /** Stage 1: what the assistant is finding out / doing first. */
  working: string
  /** Final summary shown frozen above the finished reply (answer to "What did you do?"). */
  final: string
  /** True when `final` is the generic fallback and tool names can refine it. */
  genericFinal: boolean
  /** Info-seeking tasks prefer the action summary (e.g. "Searched the web") over a past-tense echo. */
  preferToolFinal: boolean
  /** Trivial small talk (greetings/acks) — hide the live status row and the settled summary for quick replies. */
  smalltalk?: boolean
}

export const FINALIZING_STATUS = 'Writing the answer'

const MAX_SUBJECT = 52

function cleanSubject(raw: string): string {
  let s = raw
    .replace(/^[\s"'“”‘’]+|[\s"'“”‘’?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!s) return ''
  if (s.length > MAX_SUBJECT) {
    const cut = s.slice(0, MAX_SUBJECT)
    const at = cut.lastIndexOf(' ')
    s = `${(at > 24 ? cut.slice(0, at) : cut).trim()}…`
  }
  return s
}

/** Strip a leading reply-quote block and normalize whitespace before matching the request. */
function normalizePrompt(prompt: string): string {
  const lines = prompt.replace(/\r/g, '').split('\n')
  while (lines.length && (/^\s*>\s*(You|Flowr):/i.test(lines[0]) || !lines[0].trim())) lines.shift()
  return lines.join(' ').replace(/\s+/g, ' ').trim()
}

/** Drop trailing second-task clauses ("... and write report in chat") from a subject. */
function trimTrailingClause(raw: string): string {
  return raw.replace(/\s+and\s+(?:write|create|make|give|send|tell|produce|summari[sz]e|report|explain|prepare|generate)\b.*$/i, '').trim()
}

function verbPair(verb: string): { ing: string; past: string } | null {
  const map: Record<string, { ing: string; past: string }> = {
    build: { ing: 'Building', past: 'Built' },
    create: { ing: 'Creating', past: 'Created' },
    write: { ing: 'Writing', past: 'Wrote' },
    draft: { ing: 'Drafting', past: 'Drafted' },
    make: { ing: 'Making', past: 'Made' },
    plan: { ing: 'Planning', past: 'Planned' },
    prepare: { ing: 'Preparing', past: 'Prepared' },
    design: { ing: 'Designing', past: 'Designed' },
    edit: { ing: 'Editing', past: 'Edited' },
    update: { ing: 'Updating', past: 'Updated' },
    fix: { ing: 'Fixing', past: 'Fixed' },
    change: { ing: 'Changing', past: 'Changed' },
    rewrite: { ing: 'Rewriting', past: 'Rewrote' },
    improve: { ing: 'Improving', past: 'Improved' },
    add: { ing: 'Adding', past: 'Added' },
    organize: { ing: 'Organizing', past: 'Organized' },
    research: { ing: 'Researching', past: 'Researched' },
    find: { ing: 'Finding', past: 'Found' },
    'look up': { ing: 'Looking up', past: 'Looked up' },
    google: { ing: 'Looking up', past: 'Looked up' },
    search: { ing: 'Searching for', past: 'Searched for' },
  }
  return map[verb] ?? null
}

/** Derive working/final status phrases from the user's request. */
export function narratePrompt(prompt: string, hasAttachments = false): PromptNarration {
  const p = normalizePrompt(prompt)
  const generic = (): PromptNarration =>
    hasAttachments
      ? { working: 'Reviewing your attachments', final: 'Reviewed your attachments', genericFinal: false, preferToolFinal: false }
      : { working: 'Working on your request', final: 'Helped with your request', genericFinal: true, preferToolFinal: true }
  if (!p) return generic()

  if (/^(hi|hello|hey|yo|sup|good\s+(morning|afternoon|evening|night))\b[!.?\s]*$/i.test(p)) {
    return { working: 'Greeting the user', final: 'Greeted the user', genericFinal: false, preferToolFinal: false, smalltalk: true }
  }
  if (/^(thanks|thank you|thx|how are you(?: doing)?|how's it going|how is it going|what's up|whats up|ok|okay|cool|nice|great|got it|sure|bye|see you)\b[!.?\s]*$/i.test(p)) {
    return { working: 'Replying', final: 'Replied', genericFinal: false, preferToolFinal: false, smalltalk: true }
  }

  // "Summarize X and create a note" → keep both actions in the final summary.
  const sumNote = p.match(/^summari[sz]e\s+(.+?)\s+and\s+(?:create|write|make|save)\s+(?:a\s+)?note\b/i)
  if (sumNote) {
    const s = cleanSubject(sumNote[1])
    if (s) return { working: `Summarizing ${s}`, final: `Summarized ${s} and created a note`, genericFinal: false, preferToolFinal: false }
  }

  const lookup = p.match(/^(?:find|figure|look)\s*(?:out|up)?\s+(?:who|what)\s+(?:is|was|are|were)?\s*(.+)$/i)
  if (lookup) {
    const s = cleanSubject(trimTrailingClause(lookup[1]))
    const kind = /^\s*(?:find|figure|look)\s*(?:out|up)?\s+who/i.test(p) ? 'who' : 'what'
    if (s) return { working: `Finding out ${kind} ${s} is`, final: `Answered ${kind} ${s} is`, genericFinal: false, preferToolFinal: true }
  }

  const who = p.match(/^(?:who|whos|who's)\s+(?:is|was|are|were)?\s*(.+)$/i)
  if (who) {
    const s = cleanSubject(trimTrailingClause(who[1]))
    if (s) return { working: `Finding out who ${s} is`, final: `Answered who ${s} is`, genericFinal: false, preferToolFinal: true }
  }

  const what = p.match(/^what(?:\s+(?:is|was|are|were)|'s)\s+(.+)$/i)
  if (what) {
    const s = cleanSubject(trimTrailingClause(what[1]))
    if (s) return { working: `Finding out what ${s} is`, final: `Answered what ${s} is`, genericFinal: false, preferToolFinal: true }
  }

  const how = p.match(/^how\s+(?:do|does|can|could|should|to)\s+(.+)$/i)
  if (how) {
    const s = cleanSubject(how[1])
    if (s) return { working: `Figuring out how to ${s}`, final: `Explained how to ${s}`, genericFinal: false, preferToolFinal: true }
  }

  const why = p.match(/^why\s+(?:is|are|was|were|does|do|did)\s+(.+)$/i)
  if (why) {
    const s = cleanSubject(why[1])
    if (s) return { working: `Working out why ${s}`, final: `Explained why ${s}`, genericFinal: false, preferToolFinal: true }
  }

  const summarize = p.match(/^(?:summari[sz]e|summary of|tl;?dr(?:\s+of)?)\s+(.+)$/i)
  if (summarize) {
    const s = cleanSubject(summarize[1])
    if (s) return { working: `Summarizing ${s}`, final: `Summarized ${s}`, genericFinal: false, preferToolFinal: false }
  }

  const explain = p.match(/^explain\s+(.+)$/i)
  if (explain) {
    const s = cleanSubject(explain[1])
    if (s) return { working: `Explaining ${s}`, final: `Explained ${s}`, genericFinal: false, preferToolFinal: false }
  }

  const help = p.match(/^help(?:\s+me)?(?:\s+with)?\s+(.+)$/i)
  if (help) {
    const s = cleanSubject(help[1])
    if (s) return { working: `Helping with ${s}`, final: `Helped with ${s}`, genericFinal: false, preferToolFinal: false }
  }

  const action = p.match(/^(look up|google|search|build|create|write|draft|make|plan|prepare|design|edit|update|fix|change|rewrite|improve|add|organize|research|find)\s+(.+)$/i)
  if (action) {
    const pair = verbPair(action[1].toLowerCase())
    const s = cleanSubject(action[2])
    const isSearch = /^(?:look up|google|search)$/i.test(action[1])
    if (pair && s) return { working: `${pair.ing} ${s}`, final: `${pair.past} ${s}`, genericFinal: false, preferToolFinal: isSearch }
  }

  const review = p.match(/^(?:review|analy[sz]e|describe|inspect|check|compare|look at)\s+(.+)$/i)
  if (review) {
    if (hasAttachments) return { working: 'Reviewing your attachments', final: 'Reviewed your attachments', genericFinal: false, preferToolFinal: false }
    const s = cleanSubject(review[1])
    if (s) return { working: `Reviewing ${s}`, final: `Reviewed ${s}`, genericFinal: false, preferToolFinal: false }
  }

  return generic()
}

/** Concise tool-based label for weak/local models that can't produce their own narration. */
export function hostToolStatus(toolName: string): string {
  switch (toolName) {
    case 'web_search':
      return 'Searching the web'
    case 'web_extract':
      return 'Reading a web page'
    case 'list_content':
      return 'Listing notes'
    case 'search_content':
      return 'Searching notes'
    case 'read_content':
      return 'Reading a note'
    case 'read_skill':
      return 'Reading a skill'
    case 'create_skill':
      return 'Creating a skill'
    case 'update_skill':
      return 'Updating a skill'
    case 'delete_skill':
      return 'Preparing to remove a skill'
    case 'create_content':
      return 'Creating a note'
    case 'update_content':
      return 'Updating a note'
    case 'delete_vault_items':
      return 'Removing items'
    case 'list_tasks':
      return 'Checking tasks'
    case 'create_task':
      return 'Creating a task'
    case 'update_tasks':
      return 'Updating tasks'
    case 'brain_context':
      return 'Recalling memories'
    case 'brain_add_node':
      return 'Saving a memory'
    case 'brain_update_node':
    case 'brain_link':
    case 'brain_remove_node':
      return 'Updating the brain'
    case 'list_chats':
    case 'search_chats':
    case 'read_chat':
      return 'Checking past chats'
    case 'list_vault_assets':
      return 'Checking vault assets'
    case 'copy_asset':
      return 'Copying an asset'
    case 'run_command':
      return 'Running a command'
    case 'ask_user':
      return 'Asking you a question'
    case 'update_plan':
      return 'Updating the plan'
    case 'request_capability':
      return 'Checking available tools'
    default:
      return 'Working on your request'
  }
}

/** Pluralize a host tool label for repeated calls ("Reading a note" → "Reading notes"). */
function pluralizeHostLabel(label: string): string {
  return label
    .replace(/\ba note\b/, 'notes')
    .replace(/\ba task\b/, 'tasks')
    .replace(/\ba memory\b/, 'memories')
    .replace(/\ba command\b/, 'commands')
    .replace(/\ba web page\b/, 'web pages')
    .replace(/\ba question\b/, 'questions')
    .replace(/\ba saved file\b/, 'saved files')
    .replace(/\ban attachment\b/, 'attachments')
}

/**
 * Host fallback status for a tool call: repeated calls with the same label aggregate instead of
 * repeating ("Reading a note" → "Reading notes (5)").
 */
export function hostToolStatusForCount(toolName: string, count: number): string {
  const base = hostToolStatus(toolName)
  if (count <= 1) return base
  return `${pluralizeHostLabel(base)} (${count})`
}

/** Aggregate tool actions into a short Claude-style final row ("Searched the web", "Read 10 notes"). */
export function toolNarration(toolNames: string[]): string | null {
  const counts = new Map<string, number>()
  for (const n of toolNames) counts.set(n, (counts.get(n) ?? 0) + 1)
  const c = (name: string) => counts.get(name) ?? 0
  const parts: string[] = []
  const web = c('web_search') + c('web_extract')
  if (web > 0) parts.push('Searched the web')
  const skills = c('read_skill')
  if (skills > 0) parts.push(skills === 1 ? 'Consulted a skill' : `Consulted ${skills} skills`)
  const newSkills = c('create_skill')
  if (newSkills > 0) parts.push(newSkills === 1 ? 'Created a skill' : `Created ${newSkills} skills`)
  if (c('update_skill') > 0) parts.push('Updated a skill')
  const memories = c('brain_context')
  if (memories > 0) parts.push(memories === 1 ? 'Recalled a memory' : `Recalled ${memories} memories`)
  const reads = c('read_content')
  if (reads > 0) parts.push(reads === 1 ? 'Read a note' : `Read ${reads} notes`)
  const searches = c('search_content') + c('list_content')
  if (searches > 0 && reads === 0) parts.push('Searched your notes')
  const memoriesSaved = c('brain_add_node')
  if (memoriesSaved > 0) parts.push(memoriesSaved === 1 ? 'Saved a memory' : `Saved ${memoriesSaved} memories`)
  const creates = c('create_content')
  const edits = c('update_content')
  if (creates > 0 && edits === 0) parts.push('Created a note')
  else if (edits > 0) parts.push('Edited a note')
  const newTasks = c('create_task')
  if (newTasks > 0) parts.push(newTasks === 1 ? 'Created a task' : `Created ${newTasks} tasks`)
  if (c('update_tasks') > 0) parts.push('Updated your tasks')
  if (c('list_tasks') > 0) parts.push('Checked your tasks')
  const chats = c('list_chats') + c('search_chats') + c('read_chat')
  if (chats > 0) parts.push('Checked past chats')
  if (c('run_command') > 0) parts.push('Ran a command')
  if (c('delete_vault_items') + c('delete_skill') > 0) parts.push('Removed items')
  if (!parts.length) return null
  const picked = parts.slice(0, 2)
  if (picked.length === 2) picked[1] = picked[1].charAt(0).toLowerCase() + picked[1].slice(1)
  return picked.join(' and ')
}

/**
 * Final frozen status phrase. Priority: model-written custom status (Claude-style) → tool action
 * summary ("Searched the web", "Read 10 notes", "Saved a memory") → null (StepsBlock shows
 * "Worked for Xs" when there are details, or nothing for quick quiet replies).
 */
export function finalStatusFor(
  _narration: PromptNarration,
  toolNames: string[],
  stopped = false,
  opts: { hasThinking?: boolean; durationMs?: number; customStatuses?: string[] } = {},
): string | null {
  if (stopped) return null
  const custom = (opts.customStatuses ?? []).map((s) => s.trim()).filter(Boolean)
  if (custom.length) return custom[custom.length - 1]
  const set = new Set(toolNames)
  if (set.has('ask_user')) return 'Asked you a few questions'
  const tool = toolNarration(toolNames)
  if (tool) return tool
  // Every completed turn keeps a final status summary (including greetings and quick replies) so the
  // loader/timer/final row are consistent regardless of whether the model narrated its own status.
  return _narration.final || 'Replied'
}
