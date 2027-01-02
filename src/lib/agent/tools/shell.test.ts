import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createProcessTools, createRunCommandTool } from './shell'
import { listJobs } from '../jobs'
import { readTrackedProcesses } from '../processRegistry'
import { FlowrConfig } from '@/lib/vault/schemas'
import type { ApprovalDecision, ApprovalRequest, ToolContext } from '../engine'

function makeRepo(initial?: Record<string, unknown>) {
  let config = FlowrConfig.parse({ version: 1, ...(initial ?? {}) })
  return {
    getConfig: async () => config,
    updateConfig: async (patch: Record<string, unknown>) => {
      const p = patch as { shell?: Record<string, unknown>; files?: Record<string, unknown> }
      const next: Record<string, unknown> = { ...(config as Record<string, unknown>) }
      if (p.shell) next.shell = { ...config.shell, ...p.shell }
      if (p.files) next.files = { ...config.files, ...p.files }
      config = FlowrConfig.parse(next)
      return config
    },
    current: () => config,
  }
}

async function waitFor<T>(fn: () => T | Promise<T>, ok: (v: T) => boolean, attempts = 100, delayMs = 100): Promise<T> {
  let last = await fn()
  for (let i = 0; i < attempts && !ok(last); i++) {
    await new Promise((r) => setTimeout(r, delayMs))
    last = await fn()
  }
  return last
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
    expect(res.note).toContain('background: true')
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

  it('rejects workdirs outside the allowed roots and missing directories', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    // An existing folder outside the vault and the allowed roots (not the user's home).
    const outside = process.platform === 'win32' ? process.env.SystemRoot ?? 'C:\\Windows' : '/'
    const esc = JSON.parse(await run(tool, { command: 'echo hi', workdir: outside }, { vaultDir }))
    expect(esc.error).toMatch(/inside the vault or an allowed folder/i)
    const missing = JSON.parse(await run(tool, { command: 'echo hi', workdir: 'nope' }, { vaultDir }))
    expect(missing.error).toMatch(/does not exist/i)
    const notes = path.join(vaultDir, 'notes')
    await fs.mkdir(notes)
    const ok = JSON.parse(await run(tool, { command: node('process.stdout.write(process.cwd())'), workdir: 'notes' }, { vaultDir }))
    expect(ok.exit_code).toBe(0)
    expect(ok.stdout).toBe(await fs.realpath(notes))
    // A relative path that climbs out of the allowed roots is rejected (or reported missing).
    const rel = JSON.parse(await run(tool, { command: 'echo hi', workdir: '../../../../../../../../..' }, { vaultDir }))
    expect(rel.error).toMatch(/inside the vault or an allowed folder|does not exist/i)
  }, 15_000)

  it('allows workdirs inside an allowed folder (files.roots) and rejects symlink escapes', async () => {
    const allowedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-allowed-'))
    const repo = makeRepo({ shell: { mode: 'auto' }, files: { roots: [allowedDir] } })
    const tool = createRunCommandTool({ repo })
    try {
      const res = JSON.parse(
        await run(tool, { command: node('process.stdout.write(process.cwd())'), workdir: allowedDir }, { vaultDir }),
      )
      expect(res.exit_code).toBe(0)
      expect(res.stdout).toBe(await fs.realpath(allowedDir))

      // symlink inside the vault pointing at an outside location is rejected by realpath
      const outside = process.platform === 'win32' ? process.env.SystemRoot ?? 'C:\\Windows' : '/'
      const link = path.join(vaultDir, 'escape-link')
      try {
        await fs.symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
      } catch {
        return // symlink creation not permitted here — nothing to verify
      }
      const escaped = JSON.parse(await run(tool, { command: 'echo hi', workdir: 'escape-link' }, { vaultDir }))
      expect(escaped.error).toMatch(/inside the vault or an allowed folder/i)
    } finally {
      await fs.rm(allowedDir, { recursive: true, force: true })
    }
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

  it('per-chat approval override replaces shell.mode for the turn (ask → auto skips the prompt, auto → ask prompts)', async () => {
    const cfgAsk = makeRepo({ shell: { mode: 'ask' } })
    const toolAsk = createRunCommandTool({ repo: cfgAsk })
    let asked = 0
    const auto = JSON.parse(
      await run(
        toolAsk,
        { command: node("process.stdout.write('override-auto')") },
        {
          vaultDir,
          approvalModeOverride: 'auto',
          requestApproval: async () => {
            asked += 1
            return 'deny' as ApprovalDecision
          },
        },
      ),
    )
    expect(auto.stdout).toBe('override-auto')
    expect(asked).toBe(0)
    expect(cfgAsk.current().shell.mode).toBe('ask')

    const cfgAuto = makeRepo({ shell: { mode: 'auto' } })
    const toolAuto = createRunCommandTool({ repo: cfgAuto })
    let asked2 = 0
    const denied = JSON.parse(
      await run(
        toolAuto,
        { command: node("process.stdout.write('should-not-run')") },
        {
          vaultDir,
          approvalModeOverride: 'ask',
          requestApproval: async () => {
            asked2 += 1
            return 'deny' as ApprovalDecision
          },
        },
      ),
    )
    expect(denied.error).toMatch(/User denied/)
    expect(asked2).toBe(1)
    expect(cfgAuto.current().shell.mode).toBe('auto')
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
  it('background: true returns a job immediately, logs output and records exit', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const started = Date.now()
    const res = JSON.parse(
      await run(tool, { command: node("process.stdout.write('bg-hello'); process.stderr.write('bg-err')"), background: true }, { vaultDir }),
    )
    expect(Date.now() - started).toBeLessThan(5000)
    expect(res.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(typeof res.pid).toBe('number')
    expect(res.log).toBe(`.flowr/logs/jobs/${res.id}.log`)
    expect(res.hint).toMatch(/list_processes/)
    expect(res.hint).toMatch(/stop_process/)

    const job = await waitFor(() => listJobs(vaultDir).find((j) => j.id === res.id), (j) => !!j && j.exitCode !== null)
    expect(job?.status).toBe('exited')
    expect(job?.exitCode).toBe(0)
    expect(job?.endedAt).toBeTruthy()
    expect(readTrackedProcesses(vaultDir).some((p) => p.pid === res.pid)).toBe(false)

    const logPath = path.join(vaultDir, '.flowr', 'logs', 'jobs', `${res.id}.log`)
    const log = await waitFor(() => fs.readFile(logPath, 'utf8'), (t) => t.includes('bg-hello') && t.includes('bg-err'))
    expect(log).toContain('bg-hello')
    expect(log).toContain('bg-err')

    const auditPath = path.join(vaultDir, '.flowr', 'logs', 'shell.log')
    const entries = await waitFor(
      async () => (await fs.readFile(auditPath, 'utf8')).trim().split('\n').map((l) => JSON.parse(l)),
      (list) => list.some((e) => e.job_id === res.id && e.background === true && e.exit === 0),
    )
    expect(entries.find((e) => e.job_id === res.id && e.exit === null)).toMatchObject({ decision: 'allow (auto)', background: true })
    expect(entries.some((e) => e.job_id === res.id && e.exit === 0 && typeof e.duration_ms === 'number')).toBe(true)
  }, 20_000)

  it('background jobs use the same policy gate (approval, vault guards, description)', async () => {
    const askRepo = makeRepo({ shell: { mode: 'ask' } })
    const askTool = createRunCommandTool({ repo: askRepo })
    const cmd = node("process.stdout.write('bg-approved')")
    const noChannel = JSON.parse(await run(askTool, { command: cmd, background: true }, { vaultDir }))
    expect(noChannel.error).toMatch(/no approval channel/i)
    const denied = JSON.parse(
      await run(askTool, { command: cmd, background: true }, { vaultDir, requestApproval: async () => 'deny' as ApprovalDecision }),
    )
    expect(denied.error).toMatch(/User denied/)
    const missingDesc = JSON.parse(await run(askTool, { command: cmd, background: true, description: '  ' }, { vaultDir }))
    expect(missingDesc.needsDescription).toBe(true)
    const mutation = JSON.parse(await run(askTool, { command: 'mv tasks/a.md tasks/b.md', background: true }, { vaultDir }))
    expect(mutation.blocked).toBe(true)
    const page = JSON.parse(await run(askTool, { command: "python -c \"open('x.page.html','w')\"", background: true }, { vaultDir }))
    expect(page.blocked).toBe(true)
    expect(listJobs(vaultDir)).toHaveLength(0)

    let asked = 0
    const approved = JSON.parse(
      await run(
        askTool,
        { command: cmd, background: true },
        { vaultDir, requestApproval: async () => { asked++; return 'allow_once' as ApprovalDecision } },
      ),
    )
    expect(asked).toBe(1)
    expect(approved.id).toBeTruthy()
    expect(approved.log).toBe(`.flowr/logs/jobs/${approved.id}.log`)
    await waitFor(() => listJobs(vaultDir).find((j) => j.id === approved.id), (j) => !!j && j.exitCode === 0)
  }, 20_000)

  it('list_processes shows background jobs (running first, command truncated) and stop_process stops them', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const runTool = createRunCommandTool({ repo })
    const [listTool, stopTool] = createProcessTools({ repo })
    expect([listTool.name, stopTool.name]).toEqual(['list_processes', 'stop_process'])

    expect(JSON.parse(await listTool.execute({}, {})).error).toMatch(/No vault/i)
    expect(await listTool.execute({}, { vaultDir })).toBe('No background jobs.')

    // A finished job first…
    const quick = JSON.parse(await run(runTool, { command: node("process.stdout.write('quick')"), background: true }, { vaultDir }))
    await waitFor(() => listJobs(vaultDir).find((j) => j.id === quick.id), (j) => !!j && j.exitCode === 0)
    // …then a long-running one with a padded command.
    const padding = 'x'.repeat(160)
    const long = JSON.parse(
      await run(runTool, { command: `${node('setTimeout(() => {}, 60000)')} ${padding}`, background: true }, { vaultDir }),
    )

    const text = await listTool.execute({}, { vaultDir })
    expect(text).toContain('Background jobs (2)')
    expect(text.indexOf('[running]')).toBeGreaterThan(-1)
    expect(text.indexOf('[running]')).toBeLessThan(text.indexOf('[exited]'))
    expect(text).toContain(`id=${long.id}`)
    expect(text).toContain(`pid=${long.pid}`)
    expect(text).toContain(`log: .flowr/logs/jobs/${long.id}.log`)
    expect(text).toContain(`id=${quick.id}`)
    expect(text).toContain('exit=0')
    expect(text).toContain('…')
    expect(text).not.toContain(padding)

    const stopped = await stopTool.execute({ id: long.id }, { vaultDir })
    expect(stopped).toContain(`Stopped job ${long.id}`)
    expect(stopped).toContain(`.flowr/logs/jobs/${long.id}.log`)
    const after = await listTool.execute({}, { vaultDir })
    expect(after).toContain(`[stopped] id=${long.id}`)
    expect(after).not.toContain('[running]')

    const again = JSON.parse(await stopTool.execute({ id: long.id }, { vaultDir }))
    expect(again.error).toMatch(/not running/i)
    expect(JSON.parse(await stopTool.execute({ id: 'does-not-exist' }, { vaultDir })).error).toMatch(/Unknown job/i)
    expect(JSON.parse(await stopTool.execute({}, { vaultDir })).error).toMatch(/id is required/i)
    expect(JSON.parse(await stopTool.execute({ id: long.id }, {})).error).toMatch(/No vault/i)
    // let the killed child's close handler finish before afterEach removes the vault
    await new Promise((r) => setTimeout(r, 500))
  }, 30_000)

  it('list_processes / stop_process expose shell-capability, provider-safe schemas', () => {
    const [listTool, stopTool] = createProcessTools({ repo: makeRepo() })
    expect(listTool.capability).toBe('shell')
    expect(listTool.parallelSafe).toBe(true)
    expect(listTool.approvalGated).toBe(false)
    expect((listTool.parameters as { additionalProperties?: boolean }).additionalProperties).toBe(false)
    expect((listTool.parameters as { required?: string[] }).required).toEqual([])
    expect(stopTool.capability).toBe('shell')
    expect(stopTool.parallelSafe).toBe(false)
    expect(stopTool.approvalGated).toBe(false)
    expect((stopTool.parameters as { additionalProperties?: boolean }).additionalProperties).toBe(false)
    expect((stopTool.parameters as { required?: string[] }).required).toEqual(['id'])
    const runTool = createRunCommandTool({ repo: makeRepo() })
    const props = (runTool.parameters as { properties: Record<string, { type?: string }> }).properties
    expect(props.background.type).toBe('boolean')
  })

  it('uses the documented shell for single-line and multi-line commands', async () => {
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    expect(tool.description).toMatch(process.platform === 'win32' ? /powershell\.exe/i : /\/bin\/sh/)
    expect(tool.description).not.toContain('(cmd on Windows')
    const command =
      process.platform === 'win32'
        ? "$x = 'line-one'\n$y = 'line-two'\nWrite-Output \"$x|$y\""
        : "x='line-one'\ny='line-two'\necho \"$x|$y\""
    const res = JSON.parse(await run(tool, { command }, { vaultDir }))
    expect(res.exit_code).toBe(0)
    expect(String(res.stdout).trim()).toBe('line-one|line-two')
  }, 15_000)

  it('rejects bash/cmd && chaining on Windows with a clear PowerShell hint', async () => {
    if (process.platform !== 'win32') return
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    const res = JSON.parse(await run(tool, { command: 'echo one && echo two' }, { vaultDir }))
    expect(res.error).toContain("does not support '&&'")
    expect(res.error).toContain("Use ';'")
    // Quoted && inside a script argument is not chaining and must not be flagged.
    const quoted = JSON.parse(
      await run(tool, { command: node("process.stdout.write('a && b')") }, { vaultDir }),
    )
    expect(quoted.exit_code).toBe(0)
    expect(quoted.stdout).toBe('a && b')
  }, 15_000)

  it('defaults workdir to the assigned Code project root and trusts it for this turn', async () => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-code-project-'))
    const repo = makeRepo({ shell: { mode: 'auto' } })
    const tool = createRunCommandTool({ repo })
    try {
      const res = JSON.parse(
        await run(
          tool,
          { command: node('process.stdout.write(process.cwd())') },
          { vaultDir, workspaceRoot: project, extraRoots: [project] },
        ),
      )
      expect(res.exit_code).toBe(0)
      expect(res.stdout).toBe(await fs.realpath(project))
    } finally {
      await fs.rm(project, { recursive: true, force: true })
    }
  }, 15_000)

})
