import type { ToolRegistry } from '../registry'
import type { VaultRepo } from '@/lib/vault/repo'
import { contentTools } from './content'
import { taskTools } from './tasks'
import { brainTools } from './brain'
import type { ToolDef } from '../engine'

export interface BuiltinToolDeps {
  repo: VaultRepo
}

/** All vault-backed tools (content, tasks, brain). Web tools register separately (5.7). */
export function builtinTools(deps: BuiltinToolDeps): ToolDef[] {
  const { repo } = deps
  return [...contentTools(repo), ...taskTools(repo), ...brainTools(repo)]
}

/** Register the built-in vault tools into a registry (names are final — no prefix). */
export function registerBuiltinTools(registry: ToolRegistry, deps: BuiltinToolDeps): string[] {
  const tools = builtinTools(deps)
  for (const t of tools) registry.register(t)
  return tools.map((t) => t.name)
}
