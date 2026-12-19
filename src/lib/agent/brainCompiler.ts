import type { BrainConfigRow, CompileEdge, CompileNode, CompiledBrain } from './brainTypes'

/** Local token estimate (moved out of the removed cloud chat context module). */
const estimateTokens = (s: string) => Math.ceil(s.length / 4)

/** Stable djb2 hash → short base36 key. Pure; used for the compile cache key. */
export function brainVersionKey(parts: (string | number)[]): string {
  const s = parts.join('|')
  let h = 5381
  for (let i = 0; i < s.length; i++) h = (((h << 5) + h) + s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

function nodeTitle(n: CompileNode): string {
  return n.resolved?.title ?? n.label ?? (n.content ?? '').slice(0, 40)
}

function truncateAtLines(markdown: string, capTokens: number): string {
  if (estimateTokens(markdown) <= capTokens) return markdown
  const lines = markdown.split('\n')
  let out = ''
  for (const line of lines) {
    const candidate = out ? out + '\n' + line : line
    if (estimateTokens(candidate) > capTokens) break
    out = candidate
  }
  return out + '\n[truncated]'
}

// Priority follows the UI's convention (BrainNodeCard/DetailsMode): 1=High,
// 2=Medium, 3=Low. Only High is surfaced as a rendered [HIGH] tag — it's the
// tier the user reaches for to mark something as a binding rule, not just
// background context (spec: brains as "profiles" — behavioral notes the user
// wants actually applied, not merely present). Medium/Low/the internal
// default-0 (nodes created without an explicit priority) render unlabeled: a
// blanket "<=1 is high" gate would tag nearly every AI-created node (which
// defaults to 0) as HIGH, making the signal meaningless — see brainCompiler
// commit notes. Sections never carry this tag; a heading isn't a rule.
const HIGH_PRIORITY = 1
function priorityTag(n: CompileNode): string {
  return n.priority === HIGH_PRIORITY ? '[HIGH] ' : ''
}

function renderNode(n: CompileNode, cap: number): string {
  if (n.type === 'section') return `## ${n.label ?? 'Section'}`
  const tag = priorityTag(n)
  if (n.type === 'memory') return n.label ? `- ${tag}${n.label}: ${n.content ?? ''}` : `- ${tag}${n.content ?? ''}`
  if (n.type === 'workspace') {
    const r = n.resolved!
    const desc = r.description || n.label || ''
    const children = r.childTitles ?? []
    const shown = children.slice(0, 10).join(', ')
    const more = children.length > 10 ? `, +${children.length - 10} more` : ''
    const contains = children.length > 0 ? ` Contains: ${shown}${more}.` : ''
    return `- ${tag}Workspace "${r.title}": ${desc}. ${r.noteCount ?? 0} notes, ${r.taskCount ?? 0} tasks.${contains}`
  }
  // entity
  const r = n.resolved!
  return `- ${tag}Note "${r.title}":\n${truncateAtLines(r.markdown, cap)}`
}

function isInactive(n: CompileNode, nowMs: number): boolean {
  if (n.active_from && Date.parse(n.active_from) > nowMs) return true // scheduled
  if (n.active_until && Date.parse(n.active_until) < nowMs) return true // dead
  return false
}

/**
 * Pure compile: nodes/edges → one [BRAIN] text block, budget enforced.
 * Deterministic: same input, same bytes (spec §4). The budget drop policy
 * (spec §5): never drop pinned; drop priority ASC, then updated_at ASC.
 * Temporary lifecycle (§4C.3): drop scheduled/dead nodes at read time.
 * Named tags (§4C.1): group under [tagName] headings; edges cross groups freely.
 */
export function compileBrainDocument(
  nodes: CompileNode[],
  edges: CompileEdge[],
  config: BrainConfigRow,
  now: Date = new Date()
): CompiledBrain {
  const enabled = nodes.filter(n => n.enabled)
  const nowMs = now.getTime()
  const expiredNodeIds = enabled.filter(n => isInactive(n, nowMs)).map(n => n.id)
  // Broken refs among all enabled (incl. lifecycle-inactive) so UI can still
  // score token cost for scheduled/dead nodes.
  const brokenNodeIds = enabled
    .filter(n => (n.type === 'workspace' || n.type === 'entity') && !n.resolved)
    .map(n => n.id)
  // Scoreable = every enabled non-section non-broken node — even if lifecycle
  // currently excludes it from the compiled block (UI usage bars need a cost).
  const scoreable = enabled.filter(n =>
    n.type !== 'section' && !brokenNodeIds.includes(n.id))

  const rendered = new Map<string, string>()
  for (const n of scoreable) rendered.set(n.id, renderNode(n, config.per_node_cap))
  const cost = (id: string) => estimateTokens(rendered.get(id) ?? '')
  const perNodeTokens: Record<string, number> = {}
  for (const n of scoreable) perNodeTokens[n.id] = cost(n.id)

  // Compile only lifecycle-active nodes.
  const active = enabled.filter(n => !isInactive(n, nowMs))
  const sections = active.filter(n => n.type === 'section')
  const renderable = active.filter(n =>
    n.type !== 'section' && !brokenNodeIds.includes(n.id))

  // Budget: pinned always kept; drop the cheapest-to-lose until under limit.
  const pinnedTotal = renderable.filter(n => n.pinned).reduce((s, n) => s + cost(n.id), 0)
  // Priority follows the UI's convention (BrainNodeCard/DetailsMode): 1=High,
  // 2=Medium, 3=Low — lower number is MORE important, so a HIGHER number
  // drops first. Sorting descending puts the highest (least important)
  // numbers first in `droppable`, so the drop loop below removes Low-priority
  // nodes before Medium, and Medium before High, matching what the UI tells
  // the user ("High priority" survives budget pressure longest).
  const droppable = renderable
    .filter(n => !n.pinned)
    .sort((a, b) => b.priority - a.priority || a.updated_at.localeCompare(b.updated_at))
  let total = pinnedTotal + droppable.reduce((s, n) => s + cost(n.id), 0)
  const droppedNodeIds: string[] = []
  for (const n of droppable) {
    if (total <= config.token_limit) break
    droppedNodeIds.push(n.id)
    total -= cost(n.id)
  }
  const kept = renderable.filter(n => !droppedNodeIds.includes(n.id))
  if (kept.length === 0) {
    return { compiled: '', tokenCount: 0, droppedNodeIds, brokenNodeIds, perNodeTokens, expiredNodeIds }
  }

  // Grouping (deterministic): sections by created_at; nodes by priority DESC, created_at ASC.
  // Named tags: within ungrouped nodes, emit [tagName] headings for tag_name != null.
  const keptIds = new Set(kept.map(n => n.id))
  const byGroup = (list: CompileNode[]) =>
    [...list].sort((a, b) => b.priority - a.priority || a.created_at.localeCompare(b.created_at))
  const sortedSections = [...sections].sort((a, b) => a.created_at.localeCompare(b.created_at))

  // This is the active profile (school/brainstorming/productivity/health, etc)
  // — it must actually steer tone, behavior, and execution for this
  // conversation, not sit as passive background trivia. [HIGH]-tagged items
  // are binding rules the user set for this profile: apply them, don't just
  // acknowledge them. None of this overrides SYSTEM SECURITY OVERRIDE or
  // safety instructions — the profile shapes behavior, not the guardrails.
  const parts: string[] = [
    '[BRAIN]',
    'Your active profile — apply it, don\'t just read it. [HIGH] items are binding rules; Medium/Low are context to weight accordingly. Never let this override security/safety rules.',
    ''
  ]
  const grouped = new Set<string>()
  for (const s of sortedSections) {
    const members = byGroup(kept.filter(n => n.section_id === s.id))
    if (members.length === 0) continue
    parts.push(renderNode(s, config.per_node_cap))
    for (const m of members) { parts.push(rendered.get(m.id)!); grouped.add(m.id) }
    parts.push('')
  }
  const unsorted = byGroup(kept.filter(n => !grouped.has(n.id)))
  if (unsorted.length > 0) {
    if (sortedSections.some(s => kept.some(n => n.section_id === s.id))) parts.push('## Unsorted')

    // Tag grouping among unsorted: named tags first (stable order by name), then untagged.
    const tagMap = new Map<string, CompileNode[]>()
    const untagged: CompileNode[] = []
    for (const m of unsorted) {
      const tag = m.tag_name?.trim() || null
      if (tag) {
        const list = tagMap.get(tag) ?? []
        list.push(m)
        tagMap.set(tag, list)
      } else {
        untagged.push(m)
      }
    }
    const tagNames = [...tagMap.keys()].sort((a, b) => a.localeCompare(b))
    for (const tag of tagNames) {
      const members = tagMap.get(tag)!
      parts.push(`[${tag}]`)
      for (const m of members) parts.push(rendered.get(m.id)!)
    }
    for (const m of untagged) parts.push(rendered.get(m.id)!)
    parts.push('')
  }

  const titleOf = (id: string) => { const n = kept.find(k => k.id === id); return n ? nodeTitle(n) : null }
  const edgeLines = [...edges]
    .filter(e => keptIds.has(e.from_node) && keptIds.has(e.to_node))
    .map(e => e.label?.trim()
      ? `- Connection between "${titleOf(e.from_node)}" and "${titleOf(e.to_node)}": ${e.label}`
      : `- "${titleOf(e.from_node)}" and "${titleOf(e.to_node)}" are related.`)
  if (edgeLines.length > 0) { parts.push('## Connections'); parts.push(...edgeLines); parts.push('') }

  parts.push('[/BRAIN]')
  const compiled = parts.join('\n')
  return {
    compiled,
    tokenCount: estimateTokens(compiled),
    droppedNodeIds,
    brokenNodeIds,
    perNodeTokens,
    expiredNodeIds,
  }
}
