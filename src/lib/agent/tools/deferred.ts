import type { ToolDef } from '../engine'
import type { ToolRegistry } from '../registry'
import type { AgentSessionMode } from '../modes'

const CHAT_UNAVAILABLE_RE =
  /\b(shell|command|commands|terminal|console|powershell|cmd|bash|zsh|script|execute|run_command|launch|open app|open application|screenshot|screen shot|screen capture|capture screen|gui|desktop|mouse|keyboard|click|osascript|applescript)\b/i

const SHELL_TOOL_NAMES = ['run_command', 'list_processes', 'stop_process']

function short(text: string, max = 140): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

/** Deferred catalog search: returns compact name + description rows, never full schemas. */
export function createToolSearchTool(registry: ToolRegistry, sessionMode?: AgentSessionMode): ToolDef {
  return {
    name: 'tool_search',
    description:
      'Search the deferred tool catalog (tools that are not in your current schema list). Returns matching tool names with one-line descriptions. Call tool_describe with the names you need to load their schemas — then call those tools directly on the next step. Use this instead of guessing a tool name or claiming a capability is unavailable.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What you need to do, or part of a tool name (e.g. "task", "design", "page kit", "file search").' },
        limit: { type: 'number', description: 'Optional maximum matches (1–20, default 8).' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    parallelSafe: true,
    execute: async (args) => {
      const query = typeof args.query === 'string' ? args.query.trim() : ''
      if (!query) return JSON.stringify({ error: 'query is required.' })
      if (sessionMode === 'chat' && CHAT_UNAVAILABLE_RE.test(query)) {
        return 'Not available in Chat mode: this session has no shell, terminal, app-launch, GUI-control or screen-capture tools. Those require a Code session (run_command). Do not call tool_search for this again — tell the user in one short sentence that it needs a Code session (or, for a screenshot, ask them to send it), then stop.'
      }
      const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.trunc(args.limit) : 8
      const matches = registry.searchDeferred(query, rawLimit)
      if (!matches.length) {
        const deferred = registry.deferredNames()
        return `No deferred tools match "${query}". Deferred tools available: ${deferred.slice(0, 40).join(', ')}${deferred.length > 40 ? '…' : ''}`
      }
      const lines = matches.map((t) => `- ${t.name} — ${short(t.description)}`)
      return [
        `Deferred tools matching "${query}" (${matches.length}):`,
        ...lines,
        '',
        `Call tool_describe({ "names": [${matches.map((t) => JSON.stringify(t.name)).join(', ')}] }) to load the schema(s), then call the tool directly on the next step.`,
      ].join('\n')
    },
  }
}

/** Loads one or more deferred schemas and exposes those tools for the next model step. */
export function createToolDescribeTool(registry: ToolRegistry, sessionMode?: AgentSessionMode): ToolDef {
  return {
    name: 'tool_describe',
    description:
      'Load the full JSON schema for one or more deferred tools and make them available to call directly on your next step. Pass names from tool_search. Do not call a deferred tool without loading it first.',
    parameters: {
      type: 'object',
      properties: {
        names: {
          type: 'array',
          items: { type: 'string' },
          description: 'Deferred tool names to load (1–8 names, e.g. ["list_tasks", "create_task"]).',
        },
      },
      required: ['names'],
      additionalProperties: false,
    },
    parallelSafe: true,
    execute: async (args) => {
      const raw = Array.isArray(args.names) ? args.names : typeof args.name === 'string' ? [args.name] : []
      const names = [...new Set(raw.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).map((n) => n.trim()))].slice(0, 8)
      if (!names.length) return JSON.stringify({ error: 'names is required: pass one or more tool names from tool_search.' })
      const loaded: Array<{ name: string; description: string; parameters: unknown }> = []
      const already: string[] = []
      const unknown: string[] = []
      for (const name of names) {
        const tool = registry.get(name)
        if (!tool) {
          if (sessionMode === 'chat' && SHELL_TOOL_NAMES.includes(name)) {
            unknown.push(`${name} (not available in Chat mode — shell needs a Code session; do not retry)`)
          } else {
            unknown.push(name)
          }
          continue
        }
        if (registry.isDeferred(name)) registry.expose(name)
        else already.push(name)
        loaded.push({ name: tool.name, description: tool.description, parameters: tool.parameters })
      }
      const parts: string[] = []
      if (loaded.length) {
        parts.push(`Loaded ${loaded.length} tool schema${loaded.length === 1 ? '' : 's'} — available directly on your next step:`)
        for (const t of loaded) {
          parts.push(JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }))
        }
      }
      if (already.length) parts.push(`Already available (no need to load again): ${already.join(', ')}`)
      if (unknown.length) parts.push(`Unknown tool${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')} — use tool_search to find the right name.`)
      return parts.join('\n')
    },
  }
}
