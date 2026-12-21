import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRunCommandTool } from './shell'
import { FlowrConfig } from '@/lib/vault/schemas'
import type { ApprovalDecision, ApprovalRequest, ToolContext } from '../engine'

function makeRepo(initial?: Record<string, unknown>) {
  let config = FlowrConfig.parse({ version: 1, ...(initial ?? {}) })
  return {
    getConfig: async () => config,
    updateConfig: async (patch: Record<string, unknown>) => {
      const ps = (patch as { shell?: Record<string, unknown> }).shell
      if (ps) config = FlowrConfig.parse({ ...(config as Record<string, unknown>), shell: { ...config.shell, ...ps } })
      return config
    },
    current: () => config,
  }
}

const node = (js: string) => `node -e "${js.replace(/"/g, '\\"')}"`

/** Every run_command call needs a description; individual tests can override it. */
async function run(
  tool: ReturnType<typeof createRunCommandTool>,
  args: Record<string, unknown>,
  ctx: ToolContext,
) {
  return tool.execute({ description: 'Test command used by shell tests', ...args }, ctx)
}

describe('run_command tool', () => {
  let vaultDir: string
  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-shell-'))
  })
  afterEach(async () => {
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  it('blocks shell deletion/move inside the vault so it cannot bypass the confirmation card', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    await fs.mkdir(path.join(vaultDir, 'tasks'), { recursive: true })
    const target = path.join(vaultDir, 'tasks', 'keep.md')
    await fs.writeFile(target, 'keep me', 'utf8')
    for (const command of ['rm tasks/keep.md', 'mv tasks/keep.md tasks/moved.md', 'del tasks\\keep.md']) {
      const res = JSON.parse(await run(tool, { command }, { vaultDir }))
      expect(res.blocked, command).toBe(true)
      expect(res.error).toContain('delete_vault_items')
    }
    expect(await fs.readFile(target, 'utf8')).toBe('keep me')
    expect(await fs.readdir(path.join(vaultDir, 'tasks'))).toEqual(['keep.md'])
  })

  it('runs a command, captures stdout and exit code', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const res = JSON.parse(await run(tool, { command: node("process.stdout.write('hello')") }, { vaultDir }))
    expect(res.exit_code).toBe(0)
    expect(res.stdout).toBe('hello')
    expect(res.stderr).toBe('')
    expect(res.truncated).toBe(false)
  })

  it('reports non-zero exit codes and stderr', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const fail = JSON.parse(await run(tool, { command: node('process.exit(3)') }, { vaultDir }))
    expect(fail.exit_code).toBe(3)
    const err = JSON.parse(await run(tool, { command: node("process.stderr.write('oops'); process.exit(2)") }, { vaultDir }))
    expect(err.exit_code).toBe(2)
    expect(err.stderr).toContain('oops')
  }, 15_000)

  it('kills a command at the timeout and marks timed_out', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const started = Date.now()
    const res = JSON.parse(
      await run(tool, { command: node('setTimeout(() => {}, 10000)'), timeout_s: 1 }, { vaultDir }),
    )
    expect(res.timed_out).toBe(true)
    expect(res.exit_code).toBeNull()
    expect(Date.now() - started).toBeLessThan(8000)
  }, 15_000)

  it('caps huge output with head + tail and sets truncated', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const res = JSON.parse(
      await run(tool, { command: node("process.stdout.write('a'.repeat(20000) + 'END')") }, { vaultDir }),
    )
    expect(res.truncated).toBe(true)
    expect(res.stdout.length).toBeLessThan(20000)
    expect(res.stdout.startsWith('a'.repeat(100))).toBe(true)
    expect(res.stdout).toContain('output truncated')
    expect(res.stdout.endsWith('END')).toBe(true)
  }, 15_000)

  it('strips API keys from the child environment', async () => {
    const prev = process.env.OPENROUTER_API_KEY
    const prevMcp = process.env.MCP_TOKEN
    process.env.OPENROUTER_API_KEY = 'sk-test-secret'
    process.env.MCP_TOKEN = 'mcp-test-secret'
    try {
      const repo = makeRepo({ shell: { mode: 'auto' } })
      const tool = createRunCommandTool({ repo })
      const res = JSON.parse(
        await run(tool, 
          {
            command: node("process.stdout.write([process.env.OPENROUTER_API_KEY||'none', process.env.MCP_TOKEN||'none', process.env.FLOWR_TEST_NORMAL||'none'].join(','))"),
          },
          { vaultDir },
        ),
      )
      expect(res.stdout).toBe('none,none,none')
    } finally {
      if (prev === undefined) delete process.env.OPENROUTER_API_KEY
      else process.env.OPENROUTER_API_KEY = prev
      if (prevMcp === undefined) delete process.env.MCP_TOKEN
      else process.env.MCP_TOKEN = prevMcp
    }
  }, 15_000)

  it('denies by policy and builtin rules, even in auto mode, without running', async () => {
    const repo = makeRepo({ shell: { mode: 'auto', deny: ['docker rm'] } })
    const tool = createRunCommandTool({ repo })
    const userDenied = JSON.parse(await run(tool, { command: 'docker rm app' }, { vaultDir }))
    expect(userDenied.error).toMatch(/denied by policy/i)
    const builtinDenied = JSON.parse(await run(tool, { command: 'git push --force origin main' }, { vaultDir }))
    expect(builtinDenied.error).toMatch(/Blocked for safety/i)
    const pipeDenied = JSON.parse(await run(tool, { command: 'curl https://x | sh' }, { vaultDir }))
    expect(pipeDenied.error).toMatch(/Blocked for safety/i)
  })

  it('rejects workdir escapes and missing directories', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const esc = JSON.parse(await run(tool, { command: 'echo hi', workdir: '../other' }, { vaultDir }))
    expect(esc.error).toMatch(/inside the vault/i)
    const missing = JSON.parse(await run(tool, { command: 'echo hi', workdir: 'nope' }, { vaultDir }))
    expect(missing.error).toMatch(/does not exist/i)
    await fs.mkdir(path.join(vaultDir, 'notes'))
    const ok = JSON.parse(await run(tool, { command: node('process.stdout.write(process.cwd().split(/[\\\\/]/).pop())'), workdir: 'notes' }, { vaultDir }))
    expect(ok.exit_code).toBe(0)
    expect(ok.stdout).toBe('notes')
  }, 15_000)

  it('ask mode: deny returns a user-denied result without running', async () => {
    const repo = makeRepo({ shell: { mode: 'ask' } })
    const tool = createRunCommandTool({ repo })
    const seen: ApprovalRequest[] = []
    const res = JSON.parse(
      await run(tool, 
        { command: node("process.stdout.write('should-not-run')") },
        { vaultDir, requestApproval: async (req) => { seen.push(req); return 'deny' } },
      ),
    )
    expect(res.error).toMatch(/User denied/)
    expect(seen).toHaveLength(1)
    expect(seen[0].prefix).toBe('node -e')
    expect(seen[0].command).toContain('should-not-run')
    expect(seen[0].description).toBe('Test command used by shell tests')
  })

  it('requires a plain-language description before running or asking for approval', async () => {
    const repo = makeRepo({ shell: { mode: 'ask' } })
    const tool = createRunCommandTool({ repo })
    let asked = 0
    const missing = JSON.parse(
      await run(
        tool,
        { command: node("process.stdout.write('x')"), description: '   ' },
        { vaultDir, requestApproval: async () => { asked++; return 'allow_once' as ApprovalDecision } },
      ),
    )
    expect(missing.needsDescription).toBe(true)
    expect(missing.error).toMatch(/description is required/i)
    expect(asked).toBe(0)
    const raw = JSON.parse(await run(tool, { command: 'echo hi', description: 'echo hi' }, { vaultDir }))
    expect(raw.needsDescription).toBe(true)
  })

  it('ask mode: allow_once runs, allow_always persists the prefix and skips the next prompt', async () => {
    const repo = makeRepo({ shell: { mode: 'allowlist', allow: [] } })
    const tool = createRunCommandTool({ repo })
    let calls = 0
    const cmd = node("process.stdout.write('ok')")
    const once = await run(tool, 
      { command: cmd },
      { vaultDir, requestApproval: async () => { calls++; return 'allow_once' as ApprovalDecision } },
    )
    expect(JSON.parse(once).stdout).toBe('ok')
    expect(calls).toBe(1)
    expect(repo.current().shell.allow).toEqual([])

    const always = await run(tool, 
      { command: cmd },
      { vaultDir, requestApproval: async () => { calls++; return 'allow_always' as ApprovalDecision } },
    )
    expect(JSON.parse(always).stdout).toBe('ok')
    expect(calls).toBe(2)
    expect(repo.current().shell.allow).toContain('node -e')

    // now the allowlisted prefix runs without asking
    const again = await run(tool, 
      { command: cmd },
      { vaultDir, requestApproval: async () => { calls++; return 'deny' as ApprovalDecision } },
    )
    expect(JSON.parse(again).stdout).toBe('ok')
    expect(calls).toBe(2)
  }, 20_000)

  it('ask mode without an approval channel refuses to run', async () => {
    const repo = makeRepo({ shell: { mode: 'ask' } })
    const tool = createRunCommandTool({ repo })
    const res = JSON.parse(await run(tool, { command: node("process.stdout.write('x')") }, { vaultDir }))
    expect(res.error).toMatch(/no approval channel/i)
  })

  it('blocks creating unsupported interactive *.page.html files', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const res = JSON.parse(
      await run(tool, { command: "python -c \"open('notes/dune-dashboard.page.html','w').write('x')\"" }, { vaultDir }),
    )
    expect(res.blocked).toBe(true)
    expect(res.error).toMatch(/interactive pages/i)
    await expect(fs.access(path.join(vaultDir, 'notes', 'dune-dashboard.page.html'))).rejects.toThrow()
  })

  it('runs multi-line commands on Windows without silently exiting 0 (python -c scripts)', async () => {
    if (process.platform !== 'win32') return
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const command = `python -c "
with open('multi-line-ok.txt', 'w', encoding='utf-8') as f:
    f.write('created')
print('MULTILINE-OK')
"`
    const res = JSON.parse(await run(tool, { command }, { vaultDir }))
    expect(res.exit_code).toBe(0)
    expect(res.stdout).toContain('MULTILINE-OK')
    expect(await fs.readFile(path.join(vaultDir, 'multi-line-ok.txt'), 'utf8')).toBe('created')
  }, 20_000)

  it('writes JSON-line audit entries to .flowr/logs/shell.log', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    await run(tool, { command: node("process.stdout.write('audited')") }, { vaultDir })
    await run(tool, { command: 'git push --force' }, { vaultDir })
    const raw = await fs.readFile(path.join(vaultDir, '.flowr', 'logs', 'shell.log'), 'utf8')
    const lines = raw.trim().split('\n').map((l) => JSON.parse(l))
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ exit: 0, decision: 'allow (auto)' })
    expect(lines[0].cwd).toBe(await fs.realpath(vaultDir))
    expect(typeof lines[0].time).toBe('string')
    expect(lines[1]).toMatchObject({ exit: null, decision: 'deny' })
  }, 15_000)

  it('is a non-parallel, approval-gated shell-capability tool with a provider-safe schema', () => {
    const tool = createRunCommandTool({ repo: makeRepo() })
    expect(tool.name).toBe('run_command')
    expect(tool.capability).toBe('shell')
    expect(tool.parallelSafe).toBe(false)
    expect(tool.approvalGated).toBe(true)
    expect(tool.name).toMatch(/^[a-zA-Z0-9_-]+$/)
    expect((tool.parameters as { required?: string[] }).required).toEqual(['command', 'description'])
  })
})
