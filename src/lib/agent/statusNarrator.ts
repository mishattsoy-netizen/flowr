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
}

export const FINALIZING_STATUS = 'Writing the answer'
export const LONG_RUN_STATUS = 'Working through the details'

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
      ? { working: 'Reviewing your attachments', final: 'Reviewed your attachments', genericFinal: false }
      : { working: 'Working on your request', final: 'Helped with your request', genericFinal: true }
  if (!p) return generic()

  if (/^(hi|hello|hey|yo|sup|thanks|thank you|good (morning|afternoon|evening)|how are you)\b[!.?\s]*$/i.test(p)) {
    return { working: 'Replying', final: 'Replied', genericFinal: false }
  }

  // "Summarize X and create a note" → keep both actions in the final summary.
  const sumNote = p.match(/^summari[sz]e\s+(.+?)\s+and\s+(?:create|write|make|save)\s+(?:a\s+)?note\b/i)
  if (sumNote) {
    const s = cleanSubject(sumNote[1])
    if (s) return { working: `Summarizing ${s}`, final: `Summarized ${s} and created a note`, genericFinal: false }
  }

  const who = p.match(/^(?:who|whos|who's)\s+(?:is|was|are|were)?\s*(.+)$/i)
  if (who) {
    const s = cleanSubject(who[1])
    if (s) return { working: `Finding out who ${s} is`, final: `Answered who ${s} is`, genericFinal: false }
  }

  const what = p.match(/^what(?:\s+(?:is|was|are|were)|'s)\s+(.+)$/i)
  if (what) {
    const s = cleanSubject(what[1])
    if (s) return { working: `Finding out what ${s} is`, final: `Answered what ${s} is`, genericFinal: false }
  }

  const how = p.match(/^how\s+(?:do|does|can|could|should|to)\s+(.+)$/i)
  if (how) {
    const s = cleanSubject(how[1])
    if (s) return { working: `Figuring out how to ${s}`, final: `Explained how to ${s}`, genericFinal: false }
  }

  const why = p.match(/^why\s+(?:is|are|was|were|does|do|did)\s+(.+)$/i)
  if (why) {
    const s = cleanSubject(why[1])
    if (s) return { working: `Working out why ${s}`, final: `Explained why ${s}`, genericFinal: false }
  }

  const summarize = p.match(/^(?:summari[sz]e|summary of|tl;?dr(?:\s+of)?)\s+(.+)$/i)
  if (summarize) {
    const s = cleanSubject(summarize[1])
    if (s) return { working: `Summarizing ${s}`, final: `Summarized ${s}`, genericFinal: false }
  }

  const explain = p.match(/^explain\s+(.+)$/i)
  if (explain) {
    const s = cleanSubject(explain[1])
    if (s) return { working: `Explaining ${s}`, final: `Explained ${s}`, genericFinal: false }
  }

  const help = p.match(/^help(?:\s+me)?(?:\s+with)?\s+(.+)$/i)
  if (help) {
    const s = cleanSubject(help[1])
    if (s) return { working: `Helping with ${s}`, final: `Helped with ${s}`, genericFinal: false }
  }

  const action = p.match(/^(look up|google|search|build|create|write|draft|make|plan|prepare|design|edit|update|fix|change|rewrite|improve|add|organize|research|find)\s+(.+)$/i)
  if (action) {
    const pair = verbPair(action[1].toLowerCase())
    const s = cleanSubject(action[2])
    if (pair && s) return { working: `${pair.ing} ${s}`, final: `${pair.past} ${s}`, genericFinal: false }
  }

  const review = p.match(/^(?:review|analy[sz]e|describe|inspect|check|compare|look at)\s+(.+)$/i)
  if (review) {
    if (hasAttachments) return { working: 'Reviewing your attachments', final: 'Reviewed your attachments', genericFinal: false }
    const s = cleanSubject(review[1])
    if (s) return { working: `Reviewing ${s}`, final: `Reviewed ${s}`, genericFinal: false }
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
    case 'create_content':
      return 'Creating a note'
    case 'update_content':
      return 'Updating a note'
    case 'delete_vault_items':
      return 'Removing items'
    case 'list_tasks':
      return 'Listing tasks'
    case 'create_task':
      return 'Creating a task'
    case 'update_tasks':
      return 'Updating tasks'
    case 'brain_context':
      return 'Recalling memories'
    case 'brain_add_node':
    case 'brain_update_node':
    case 'brain_link':
    case 'brain_remove_node':
      return 'Updating the brain'
    case 'list_chats':
    case 'search_chats':
    case 'read_chat':
      return 'Checking past chats'
    case 'run_command':
      return 'Running a command'
    case 'ask_user':
      return 'Asking you a question'
    case 'request_capability':
      return 'Checking available tools'
    default:
      return 'Working on your request'
  }
}

/** Final frozen status phrase; refines the generic fallback using which tools actually ran. */
export function finalStatusFor(narration: PromptNarration, toolNames: string[], stopped = false): string | null {
  if (stopped) return null
  const set = new Set(toolNames)
  // A questionnaire ends the turn waiting for the user — don't claim the task was completed.
  if (set.has('ask_user')) return 'Asked you a few questions'
  if (!narration.genericFinal) return narration.final
  if (set.has('update_content') || set.has('create_content')) {
    if (set.has('create_content') && !set.has('update_content')) return 'Created a note'
    return 'Edited a note'
  }
  if (set.has('create_task') || set.has('update_tasks')) return 'Updated your tasks'
  if (set.has('web_search') || set.has('web_extract')) return 'Answered your question'
  if (set.has('brain_context') || set.has('brain_add_node') || set.has('brain_update_node')) return 'Recalled your memories'
  if (set.has('list_content') || set.has('search_content') || set.has('read_content')) return 'Looked through your notes'
  if (set.has('run_command')) return 'Ran a command'
  return narration.final
}
