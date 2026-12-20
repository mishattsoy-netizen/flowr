import type { ToolRegistry } from '../registry'
import type { VaultRepo } from '@/lib/vault/repo'
import { contentTools } from './content'
import { taskTools } from './tasks'
import { brainTools } from './brain'
import { batchTools } from './batch'
import { createWebTools, type WebToolsConfig } from '../web'
import type { WebEnv } from '../web/types'
import type { ToolDef } from '../engine'

export interface BuiltinToolDeps {
  repo: VaultRepo
  /** When present, web_search + web_extract are registered too (task 5.7). */
  web?: { config: WebToolsConfig; env?: WebEnv }
}

/** All built-in tools: vault content, tasks, brain and (optionally) web. */
export function builtinTools(deps: BuiltinToolDeps): ToolDef[] {
  const { repo } = deps
  const tools = [...contentTools(repo), ...taskTools(repo), ...brainTools(repo), ...batchTools(repo)]
  if (deps.web) tools.push(...createWebTools(deps.web.config, deps.web.env ?? {}))
  return tools
}

/** Register the built-in tools into a registry (names are final — no prefix). */
export function registerBuiltinTools(registry: ToolRegistry, deps: BuiltinToolDeps): string[] {
  const tools = builtinTools(deps)
  for (const t of tools) registry.register(t)
  return tools.map((t) => t.name)
}
