import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { ToolRegistry } from './registry'
import { registerBuiltinTools } from './tools'
import { PRESETS } from './presets'
import { CHAT_CORE_TOOLS, CODE_CORE_TOOLS, CORE_TOOL_TARGET, META_TOOL_NAMES, normalizeSessionMode, sessionModeFromChat } from './modes'

let vaultDir: string
let repo: VaultRepo

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-modes-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

describe('session modes — real toolsets', () => {
  it('session mode is locked by chat metadata; only a new draft uses the requested mode', () => {
    expect(normalizeSessionMode(undefined)).toBe('chat')
    expect(normalizeSessionMode('code')).toBe('code')
    expect(sessionModeFromChat({ session_mode: 'code' }, 'chat')).toBe('code')
    expect(sessionModeFromChat({ session_mode: 'chat' }, 'code')).toBe('chat')
    expect(sessionModeFromChat(null, 'code')).toBe('code')
    // legacy chats without metadata default to chat and ignore the body
    expect(sessionModeFromChat({}, 'code')).toBe('chat')
  })

  it('Chat mode exposes compact vault/visual tools, never shell, and keeps the rest deferred', () => {
    const reg = new ToolRegistry()
    registerBuiltinTools(reg, { repo, preset: PRESETS.default, sessionMode: 'chat' })
    const visible = reg.visibleNames()
    expect(reg.list().map((t) => t.name)).toEqual(visible)
    expect(visible.length).toBeLessThanOrEqual(CORE_TOOL_TARGET)
    expect(visible).toEqual(expect.arrayContaining(['read_content', 'render_widget', 'create_page', 'update_page', 'tool_search', 'tool_describe']))
    expect(visible).not.toContain('run_command')
    expect(reg.has('run_command')).toBe(false)
    expect(reg.has('list_processes')).toBe(false)
    expect(reg.deferredNames()).toEqual(expect.arrayContaining(['write_file', 'list_tasks', 'brain_context', 'design_tokens']))
    expect(reg.deferredNames()).not.toContain('tool_search')
  })

  it('Code mode exposes coding core tools and defers pages/design/vault tools', () => {
    const reg = new ToolRegistry()
    registerBuiltinTools(reg, { repo, preset: PRESETS.default, sessionMode: 'code' })
    const visible = reg.visibleNames()
    expect(reg.list().map((t) => t.name)).toEqual(visible)
    expect(visible.length).toBeLessThanOrEqual(18)
    expect(visible).toEqual(
      expect.arrayContaining(['read_file', 'search_files', 'edit_file', 'run_command', 'update_plan', 'workspace_state', 'tool_search', 'tool_describe']),
    )
    expect(visible).not.toContain('render_widget')
    expect(visible).not.toContain('design_tokens')
    expect(reg.deferredNames()).toEqual(expect.arrayContaining(['render_widget', 'create_page', 'design_tokens', 'list_tasks']))
  })

  it('tool_search finds deferred tools and tool_describe loads their schema for the next hop', async () => {
    const reg = new ToolRegistry()
    registerBuiltinTools(reg, { repo, preset: PRESETS.default, sessionMode: 'code' })
    expect(reg.list().map((t) => t.name)).not.toContain('list_tasks')
    const search = reg.get('tool_search')!
    const found = await search.execute({ query: 'task' }, { vaultDir })
    expect(found).toContain('list_tasks')
    expect(found).toContain('tool_describe')
    const describe = reg.get('tool_describe')!
    const loaded = await describe.execute({ names: ['list_tasks'] }, { vaultDir })
    expect(loaded).toContain('"name":"list_tasks"')
    expect(loaded).toContain('"parameters"')
    expect(reg.list().map((t) => t.name)).toContain('list_tasks')
    expect(reg.isDeferred('list_tasks')).toBe(false)
    // Unknown tools return a clear error list instead of throwing.
    expect(await describe.execute({ names: ['nope_tool'] }, { vaultDir })).toContain('Unknown tool')
  })

  it('keeps the core tool lists small and free of shell in Chat', () => {
    expect(CHAT_CORE_TOOLS.length + 1 + META_TOOL_NAMES.length).toBeLessThanOrEqual(CORE_TOOL_TARGET)
    expect(CODE_CORE_TOOLS.length + 1 + META_TOOL_NAMES.length).toBeLessThanOrEqual(18)
    expect(CHAT_CORE_TOOLS).not.toContain('run_command')
  })

  it('builds distinct Chat and Code system prompts with deferred catalog and workspace facts', async () => {
    const { buildSystemPrompt } = await import('./prompt')
    const code = buildSystemPrompt({
      platform: 'win32',
      vaultName: 'Vault',
      vaultRoot: 'C:/vault',
      sessionMode: 'code',
      workspaceBlock: '## Workspace snapshot\nProject root: C:/repo',
      toolNames: ['read_file', 'run_command', 'tool_search', 'tool_describe'],
      allToolNames: ['read_file', 'write_file', 'run_command', 'render_widget', 'tool_search', 'tool_describe'],
      deferredToolNames: ['write_file', 'render_widget'],
      skills: [{ name: 'coding-guide', description: 'How to code here.' }],
    })
    expect(code).toContain('You are Flowr in Code mode')
    expect(code).toContain('## Environment')
    expect(code).toContain('PowerShell')
    expect(code).toContain('## Workspace snapshot')
    expect(code).toContain('Deferred tools')
    expect(code).toContain('write_file')
    expect(code).not.toContain('## Interactive pages & widgets')
    expect(code).not.toContain('You are Flowr — the assistant built into this local workspace')

    const chat = buildSystemPrompt({
      platform: 'linux',
      sessionMode: 'chat',
      toolNames: ['read_content', 'render_widget', 'tool_search', 'tool_describe'],
      allToolNames: ['read_content', 'render_widget', 'tool_search', 'tool_describe'],
      deferredToolNames: ['list_tasks'],
    })
    expect(chat.startsWith('You are Flowr —')).toBe(true)
    expect(chat).toContain('Available tools right now: read_content, render_widget, tool_search, tool_describe')
    expect(chat).toContain('Deferred tools (not loaded yet')
    expect(chat).toContain('list_tasks')
    expect(chat).toContain('Chat-mode limits')
    expect(chat).toContain('File tools in Chat mode only work inside the vault')
  })

  it('Chat tool_search/tool_describe answer shell and screenshot requests without looping', async () => {
    const reg = new ToolRegistry()
    registerBuiltinTools(reg, { repo, preset: PRESETS.default, sessionMode: 'chat' })
    const search = reg.get('tool_search')!
    const out = await search.execute({ query: 'run shell command screenshot open app' }, { vaultDir })
    expect(out).toContain('Not available in Chat mode')
    expect(out).toContain('Do not call tool_search for this again')
    expect(out).not.toContain('Deferred tools matching')
    const desc = reg.get('tool_describe')!
    const missing = await desc.execute({ names: ['run_command'] }, { vaultDir })
    expect(missing).toContain('not available in Chat mode')
  })

  it('Telegram Chat prompt states shell/GUI/screenshot limits up front', async () => {
    const { buildSystemPrompt } = await import('./prompt')
    const tg = buildSystemPrompt({
      platform: 'darwin',
      surface: 'telegram',
      sessionMode: 'chat',
      toolNames: ['read_content', 'tool_search', 'tool_describe'],
      allToolNames: ['read_content', 'tool_search', 'tool_describe'],
    })
    expect(tg).toContain('## Channel: Telegram (phone)')
    expect(tg).toContain('You cannot run shell commands, launch or control apps, capture the computer screen')
    expect(tg).toContain('do not search for shell or screenshot tools')
  })
})
