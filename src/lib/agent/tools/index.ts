import type { ToolRegistry } from '../registry'
import type { VaultRepo } from '@/lib/vault/repo'
import { contentTools } from './content'
import { createUpdatePlanTool } from './plan'
import { chatTools } from './chats'
import { taskTools } from './tasks'
import { brainTools } from './brain'
import { batchTools } from './batch'
import { createWebTools, type WebToolsConfig } from '../web'
import { PRESETS, requestCapabilityTool, type AgentPresetConfig } from '../presets'
import { createRunCommandTool, createProcessTools } from './shell'
import { createFileTools } from './files'
import { createPaneTools } from './pane'
import { createExportTools } from './export'
import { canvasTools } from './canvas'
import { createConvertTools } from './convert'
import { createAskUserTool } from './askUser'
import { assetTools } from './assets'
import { mediaTools } from './media'
import { createSkillTools } from './skills'
import { designTools } from './design'
import { profileTools } from './profiles'
import { flowrTools } from './flowr'
import { pageTools } from './pages'
import { connectorTools } from './connectors'
import { workspaceTools } from './workspace'
import { choicesTools } from './choices'
import { maintenanceTools } from './maintenance'
import { vaultAdminTools } from './vaults'
import { createToolSearchTool, createToolDescribeTool } from './deferred'
import { CHAT_EXCLUDED_TOOLS, META_TOOL_NAMES, coreToolNamesForMode, type AgentSessionMode } from '../modes'
import type { WebEnv } from '../web/types'
import type { ToolDef } from '../engine'

export interface BuiltinToolDeps {
  repo: VaultRepo
  /** When present, web_search + web_extract are registered too (task 5.7). */
  web?: { config: WebToolsConfig; env?: WebEnv }
  /** Effective agent preset config (capabilities gate which tools register). Default: Default preset. */
  preset?: AgentPresetConfig
  /** Real session mode; Chat hides shell entirely, Code keeps all tools behind the deferred catalog. */
  sessionMode?: AgentSessionMode
}

/**
 * All built-in tools: vault content, tasks, brain, batch, plus capability-gated web tools
 * and the always-present `request_capability` tool.
 */
export function builtinTools(deps: BuiltinToolDeps): ToolDef[] {
  const { repo } = deps
  const preset = deps.preset ?? PRESETS.default
  const tools = [...contentTools(repo), ...chatTools(repo), ...taskTools(repo), ...brainTools(repo), ...batchTools(repo), ...assetTools(repo), ...mediaTools(repo), ...createSkillTools(repo), ...designTools(repo), ...profileTools(repo), ...flowrTools(repo), ...maintenanceTools(repo), ...vaultAdminTools(repo), ...pageTools(repo), ...connectorTools(repo), ...workspaceTools(), ...choicesTools(), createAskUserTool(), createUpdatePlanTool()]
  if (deps.web && preset.capabilities.web) {
    tools.push(...createWebTools(deps.web.config, deps.web.env ?? {}).map((t) => ({ ...t, capability: 'web' as const })))
  }
  if (preset.capabilities.shell) tools.push(createRunCommandTool({ repo }), ...createProcessTools({ repo }))
  if (preset.capabilities.app) tools.push(...createFileTools({ repo }), ...createPaneTools({ repo }), ...createExportTools({ repo }), ...canvasTools({ repo }), ...createConvertTools({ repo }))
  tools.push(requestCapabilityTool(preset, deps.sessionMode))
  let result = tools.filter((t) => !t.capability || preset.capabilities[t.capability])
  if (deps.sessionMode === 'chat') {
    result = result.filter((t) => !CHAT_EXCLUDED_TOOLS.includes(t.name))
  }
  return result
}

/** Register the built-in tools into a registry (names are final — no prefix). */
export function registerBuiltinTools(registry: ToolRegistry, deps: BuiltinToolDeps): string[] {
  const tools = builtinTools(deps)
  for (const t of tools) registry.register(t)
  if (deps.sessionMode) {
    const core = coreToolNamesForMode(deps.sessionMode)
    for (const t of tools) {
      if (!core.has(t.name)) registry.defer(t.name)
    }
    registry.register(createToolSearchTool(registry, deps.sessionMode))
    registry.register(createToolDescribeTool(registry, deps.sessionMode))
    return [...tools.map((t) => t.name), ...META_TOOL_NAMES]
  }
  return tools.map((t) => t.name)
}
