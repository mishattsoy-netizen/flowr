import type { ModelToolCall } from './types'

/** One streamed tool-call delta, as providers send it in `delta.tool_calls`. */
export interface ToolCallDelta {
  index?: number | null
  id?: string | number | null
  function?: { name?: string | null; arguments?: string | Record<string, unknown> | null } | null
}

/**
 * String-aware bracket balance: true when the JSON text looks structurally
 * complete (depth back to 0 and some opener was seen). Not strict JSON
 * validity — "{\"a\":1,}" is closed. Mirrors Hermes's `_arguments_closed`.
 */
export function isArgumentsClosed(raw: string): boolean {
  let depth = 0
  let inString = false
  let escaped = false
  let sawOpen = false
  for (const ch of raw) {
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{' || ch === '[') {
      depth++
      sawOpen = true
    } else if (ch === '}' || ch === ']') depth--
  }
  return sawOpen && depth <= 0
}

interface Slot {
  id: string
  name: string
  parts: string[]
}

/**
 * Accumulates streamed tool-call deltas into complete calls. Handles the
 * provider quirks Hermes handles (agent/chat_completion_helpers_tool_calls.py):
 *  - arguments arrive as fragments and must be joined once, not string-concatenated per delta;
 *  - some routes re-send the full function name on every chunk → assign, never append;
 *  - Ollama-style providers reuse `index: 0` for parallel calls and tell them
 *    apart only by a fresh `id`; a new id with a function name (or after the
 *    previous arguments closed) opens a new slot;
 *  - integer ids are stringified; missing ids are synthesised at materialise time.
 */
export class ToolCallAccumulator {
  private readonly byIndex = new Map<number, Slot>()
  private readonly order: Slot[] = []

  private newSlot(rawIndex: number): Slot {
    const slot: Slot = { id: '', name: '', parts: [] }
    this.order.push(slot)
    this.byIndex.set(rawIndex, slot)
    return slot
  }

  feed(delta: ToolCallDelta | null | undefined): void {
    if (!delta) return
    const rawIndex = typeof delta.index === 'number' ? delta.index : 0
    const fn = delta.function ?? {}
    const incomingId =
      typeof delta.id === 'string' ? delta.id.trim() : typeof delta.id === 'number' ? String(delta.id) : ''
    const incomingName = typeof fn.name === 'string' ? fn.name : ''

    let slot = this.byIndex.get(rawIndex)
    if (
      slot &&
      incomingId &&
      slot.id &&
      incomingId !== slot.id &&
      incomingName &&
      (incomingName !== slot.name || isArgumentsClosed(slot.parts.join('')))
    ) {
      // Same provider index reused by a new call (Ollama-style parallel batch).
      slot = this.newSlot(rawIndex)
    } else if (!slot) {
      slot = this.newSlot(rawIndex)
    }

    if (incomingId && !slot.id) slot.id = incomingId
    if (incomingName) slot.name = incomingName
    const args = fn.arguments
    if (typeof args === 'string') {
      if (args.length > 0) slot.parts.push(args)
    } else if (args && typeof args === 'object') {
      slot.parts.push(JSON.stringify(args))
    }
  }

  /** Completed calls in the order their slots first appeared. */
  materialize(): ModelToolCall[] {
    const out: ModelToolCall[] = []
    for (const slot of this.order) {
      if (!slot.name && slot.parts.length === 0) continue
      const index = out.length
      out.push({
        id: slot.id || `call_${index}_${slot.name || 'tool'}`,
        name: slot.name,
        arguments: slot.parts.join(''),
      })
    }
    return out
  }
}

/**
 * Post-stream checks shared by the clients:
 *  - empty arguments: `{}` when the tool takes no required parameters;
 *  - stream ended without a finish_reason and the args don't parse → `truncated`
 *    (never execute, never "repair": a closed prefix silently loses data);
 *  - parse failure with a finish_reason → keep the raw string so the loop can
 *    report "Invalid tool arguments" to the model.
 */
export function finalizeToolCalls(
  calls: ModelToolCall[],
  finishReason: string | null | undefined,
  tools?: Array<{ name: string; parameters: Record<string, unknown> }>,
): ModelToolCall[] {
  return calls.map((call, i) => {
    const base: ModelToolCall = { ...call, id: call.id || `call_${i}_${call.name || 'tool'}` }
    const raw = call.arguments.trim()
    if (raw === '') {
      if (finishReason === null || finishReason === undefined) return { ...base, arguments: '', truncated: true }
      const schema = tools?.find((t) => t.name === call.name)
      const required = schema?.parameters && Array.isArray((schema.parameters as { required?: unknown }).required)
        ? ((schema.parameters as { required?: unknown[] }).required ?? [])
        : []
      return { ...base, arguments: required.length > 0 ? '' : '{}' }
    }
    try {
      JSON.parse(raw)
      return { ...base, arguments: raw }
    } catch {
      if (finishReason === null || finishReason === undefined) return { ...base, truncated: true }
      return { ...base, arguments: raw }
    }
  })
}
