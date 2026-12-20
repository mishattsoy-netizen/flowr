import type { ToolDef, ToolSchema } from './engine'

/** Tool names must be provider-safe: letters, digits, underscore, hyphen; 1–64 chars. */
export const TOOL_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/

const PREFIX_RE = /^[a-zA-Z0-9_-]{1,48}$/

function validateTool(tool: ToolDef, label: string): void {
  if (!tool || typeof tool !== 'object') throw new Error(`${label}: tool definition must be an object`)
  if (typeof tool.name !== 'string' || !TOOL_NAME_RE.test(tool.name)) {
    throw new Error(`${label}: invalid tool name ${JSON.stringify(tool.name)} — must match ${TOOL_NAME_RE}`)
  }
  if (typeof tool.description !== 'string' || !tool.description.trim()) {
    throw new Error(`${label} "${tool.name}": description is required`)
  }
  if (
    !tool.parameters ||
    typeof tool.parameters !== 'object' ||
    Array.isArray(tool.parameters)
  ) {
    throw new Error(`${label} "${tool.name}": parameters must be a JSON Schema object`)
  }
  if (typeof tool.execute !== 'function') {
    throw new Error(`${label} "${tool.name}": execute must be a function`)
  }
}

/**
 * The set of tools offered to a model for one turn.
 * Built-ins, MCP tools (`<server>__<tool>`) and plugin tools all land here.
 */
export class ToolRegistry {
  private readonly tools = new Map<string, ToolDef>()

  register(tool: ToolDef): void {
    validateTool(tool, 'register')
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered`)
    }
    this.tools.set(tool.name, tool)
  }

  /**
   * Register tools under a namespace: `<prefix>__<name>`.
   * Atomic — if any tool is invalid nothing is registered.
   */
  registerPrefixed(prefix: string, tools: ToolDef[]): void {
    if (typeof prefix !== 'string' || !PREFIX_RE.test(prefix)) {
      throw new Error(`Invalid tool prefix ${JSON.stringify(prefix)} — must match ${PREFIX_RE}`)
    }
    const pending: ToolDef[] = tools.map((tool) => {
      const name = `${prefix}__${tool?.name ?? ''}`
      const prefixed: ToolDef = { ...tool, name }
      validateTool(prefixed, `registerPrefixed("${prefix}")`)
      if (this.tools.has(name)) throw new Error(`Tool "${name}" is already registered`)
      return prefixed
    })
    // Reject duplicates inside the same batch before mutating anything.
    const incoming = new Set<string>()
    for (const t of pending) {
      if (incoming.has(t.name)) throw new Error(`Tool "${t.name}" appears twice in this batch`)
      incoming.add(t.name)
    }
    for (const t of pending) this.tools.set(t.name, t)
  }

  get(name: string): ToolDef | undefined {
    return this.tools.get(name)
  }

  has(name: string): boolean {
    return this.tools.has(name)
  }

  /** Provider-facing schemas, in registration order (no execute functions). */
  list(): ToolSchema[] {
    return [...this.tools.values()].map(({ name, description, parameters }) => ({
      name,
      description,
      parameters,
    }))
  }

  names(): string[] {
    return [...this.tools.keys()]
  }

  get size(): number {
    return this.tools.size
  }
}
