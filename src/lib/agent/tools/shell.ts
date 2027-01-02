import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { ToolContext, ToolDef } from '../engine'
import { KNOWN_KEY_NAMES } from '@/lib/vault/env'
import { defaultRoots } from '@/lib/files/access'
import { trackProcess, untrackProcess } from '../processRegistry'
import { listJobs, startBackgroundJob, stopJob } from '../jobs'
import { spawnShellChild, shellKind } from '../shell/spawn'
import { shellIdentity } from '../shell/spawn'
import type { VaultRepo } from '@/lib/vault/repo'
import {
  classifyCommand,
  matchesPrefix,
  shellPolicyFromConfig,
  vaultMutationCommandReason,
  type ShellClassification,
  type ShellPolicy,
} from '../shell/policy'

/** In-line output limits (bytes). Output past this keeps head 8 KB + tail 4 KB. */
export const SHELL_HEAD_BYTES = 8 * 1024
export const SHELL_TAIL_BYTES = 4 * 1024

class BoundedOutput {
  private head: string[] = []
  private headLen = 0
  private tail = ''
  truncated = false

  push(chunk: Buffer | string): void {
    const s = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    if (!s) return
    if (!this.truncated && this.headLen + s.length <= SHELL_HEAD_BYTES) {
      this.head.push(s)
      this.headLen += s.length
      return
    }
    if (!this.truncated) {
      // Fill the remaining head, then switch to tail-only collection.
      const room = Math.max(0, SHELL_HEAD_BYTES - this.headLen)
      if (room > 0) {
        this.head.push(s.slice(0, room))
        this.headLen += room
      }
      this.truncated = true
      this.tail = s
    } else {
      this.tail += s
    }
    if (this.tail.length > SHELL_TAIL_BYTES) this.tail = this.tail.slice(this.tail.length - SHELL_TAIL_BYTES)
  }

  text(): string {
    if (!this.truncated) return this.head.join('')
    return `${this.head.join('')}\n[… output truncated — kept first ${SHELL_HEAD_BYTES} + last ${SHELL_TAIL_BYTES} characters …]\n${this.tail}`
  }
}

/** Strip API keys (and Flowr's own secrets) from the child environment. */
export function sanitizedEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: Record<string, string> = {}
  const blocked = new Set<string>(KNOWN_KEY_NAMES as readonly string[])
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue
    if (blocked.has(k)) continue
    out[k] = v
  }
  return out as NodeJS.ProcessEnv
}

export interface ShellExecResult {
  exit_code: number | null
  stdout: string
  stderr: string
  truncated: boolean
  timed_out?: boolean
  error?: string
}

/** Spawn one command through the OS shell, capturing bounded output. Never interactive. */
export function runShellCommand(opts: {
  command: string
  cwd: string
  timeoutMs: number
  env?: NodeJS.ProcessEnv
  signal?: AbortSignal
  /** When set, the child pid is tracked in `.flowr/state/processes.json` for cleanup on quit. */
  vaultDir?: string
  chatId?: string
}): Promise<ShellExecResult> {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32'
    let settled = false
    const stdout = new BoundedOutput()
    const stderr = new BoundedOutput()
    let child: ReturnType<typeof spawn>
    try {
      const env = sanitizedEnv(opts.env ?? process.env)
      // One deterministic shell per OS: PowerShell on Windows, /bin/sh on POSIX (see shell/spawn.ts).
      child = spawnShellChild(opts.command, { cwd: opts.cwd, env })
    } catch (e) {
      resolve({ exit_code: null, stdout: '', stderr: '', truncated: false, error: e instanceof Error ? e.message : String(e) })
      return
    }
    if (opts.vaultDir && child.pid) {
      trackProcess(opts.vaultDir, {
        pid: child.pid,
        command: opts.command,
        startedAt: new Date().toISOString(),
        ...(opts.chatId ? { chatId: opts.chatId } : {}),
      })
    }
    const untrack = () => {
      if (opts.vaultDir && child.pid) untrackProcess(opts.vaultDir, child.pid)
    }

    let timedOut = false
    let aborted = false
    let killTimer: ReturnType<typeof setTimeout> | null = null
    const killTree = () => {
      try {
        if (isWin && child.pid) {
          const tk = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
          tk.on('error', () => {
            try {
              child.kill()
            } catch {
              /* already gone */
            }
          })
        } else {
          child.kill('SIGKILL')
        }
      } catch {
        try {
          child.kill()
        } catch {
          /* already gone */
        }
      }
      // Last-resort settle if no 'close' event arrives after the kill.
      killTimer = setTimeout(() => finish(null), 3000)
    }

    const finish = (code: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (killTimer) clearTimeout(killTimer)
      opts.signal?.removeEventListener('abort', onAbort)
      untrack()
      resolve({
        exit_code: timedOut ? null : code,
        stdout: stdout.text(),
        stderr: stderr.text(),
        truncated: stdout.truncated || stderr.truncated,
        ...(timedOut ? { timed_out: true } : {}),
        ...(aborted && !timedOut ? { error: 'Command aborted by user.' } : {}),
      })
    }

    const onAbort = () => {
      if (settled) return
      aborted = true
      killTree()
    }
    if (opts.signal?.aborted) onAbort()
    else opts.signal?.addEventListener('abort', onAbort, { once: true })

    const timer = setTimeout(() => {
      if (settled) return
      timedOut = true
      killTree()
    }, Math.max(100, opts.timeoutMs))
    if (typeof (timer as { unref?: () => void }).unref === 'function') (timer as { unref: () => void }).unref()

    child.stdout?.on('data', (d: Buffer) => stdout.push(d))
    child.stderr?.on('data', (d: Buffer) => stderr.push(d))
    child.on('error', (e) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (killTimer)      clearTimeout(killTimer)
      opts.signal?.removeEventListener('abort', onAbort)
      untrack()
      resolve({ exit_code: null, stdout: stdout.text(), stderr: stderr.text(), truncated: false, error: e.message })
    })
    child.on('close', (code) => finish(typeof code === 'number' ? code : null))
  })
}

/** True when a command uses unquoted bash/cmd chaining that Windows PowerShell 5.1 rejects. */
function hasUnquotedPowerShellChain(command: string): boolean {
  let quote: '"' | "'" | null = null
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]
    if (quote) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if ((ch === '&' && command[i + 1] === '&') || (ch === '|' && command[i + 1] === '|')) return true
  }
  return false
}

interface AuditEntry {
  time: string
  command: string
  description?: string
  cwd: string
  exit: number | null
  decision: string
  decision_source?: string
  duration_ms?: number
  timed_out?: boolean
  truncated?: boolean
  /** True for background jobs (start entry has exit null; a second entry is written when it ends). */
  background?: boolean
  job_id?: string
}

/**
 * Append one audit record. Audit logging must never break the tool, but a failure is returned
 * so the caller can surface it to the user instead of losing it silently (5o.5).
 */
async function appendShellLog(vaultDir: string, entry: AuditEntry): Promise<string | null> {
  try {
    const dir = path.join(vaultDir, '.flowr', 'logs')
    await fs.mkdir(dir, { recursive: true })
    await fs.appendFile(path.join(dir, 'shell.log'), `${JSON.stringify(entry)}\n`, 'utf8')
    return null
  } catch (err) {
    return `shell audit log (.flowr/logs/shell.log) could not be written: ${err instanceof Error ? err.message : String(err)}`
  }
}

function isInsideDir(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * Resolve `workdir` for run_command (Slice 5m.7c). Relative paths resolve against the vault
 * root; absolute paths are used as given. The directory must exist, be a directory, and its
 * real path must live inside the vault or an allowed folder (defaultRoots = vault + home,
 * plus flowr.yaml `files.roots`) — symlink escapes are rejected.
 */
async function resolveAllowedWorkdir(
  vaultDir: string,
  workdir: string | undefined,
  extraRoots: string[],
  defaultDir?: string,
): Promise<{ ok: true; dir: string } | { ok: false; error: string }> {
  const w = typeof workdir === 'string' ? workdir.trim() : ''
  if (w.includes('\0')) return { ok: false, error: 'Invalid workdir.' }
  const vaultRoot = path.resolve(vaultDir)
  const baseDir = defaultDir ? path.resolve(defaultDir) : vaultRoot
  const candidate = !w || w === '.' ? baseDir : path.isAbsolute(w) ? path.resolve(w) : path.resolve(baseDir, w)
  const insideMessage = 'workdir must be inside the vault or an allowed folder.'

  // Allowed roots: vault + home (defaultRoots) + configured files.roots, realpath'd when they exist.
  const allowed: string[] = []
  const addRoot = async (r: string) => {
    const t = r.trim()
    if (!t) return
    let resolved: string
    try {
      resolved = await fs.realpath(t)
    } catch {
      resolved = path.resolve(t)
    }
    if (!allowed.includes(resolved)) allowed.push(resolved)
  }
  for (const r of [vaultDir, ...defaultRoots(vaultDir), ...extraRoots]) {
    if (typeof r === 'string') await addRoot(r)
  }

  let realDir: string | null = null
  try {
    realDir = await fs.realpath(candidate)
  } catch {
    realDir = null
  }
  if (realDir === null) {
    // Missing directory: still report outside-root paths as a workdir escape (lexical check).
    const lexicalRoots = [vaultRoot, ...allowed]
    if (!lexicalRoots.some((root) => isInsideDir(root, candidate))) return { ok: false, error: insideMessage }
    return { ok: false, error: 'workdir does not exist.' }
  }
  if (!allowed.some((root) => isInsideDir(root, realDir))) return { ok: false, error: insideMessage }
  try {
    const st = await fs.stat(realDir)
    if (!st.isDirectory()) return { ok: false, error: 'workdir is not a directory.' }
  } catch {
    return { ok: false, error: 'workdir does not exist.' }
  }
  return { ok: true, dir: realDir }
}

export interface RunCommandDeps {
  repo: Pick<VaultRepo, 'getConfig' | 'updateConfig'>
  /** Override head/tail? (tests use the exported defaults) */
  headBytes?: number
  tailBytes?: number
}

// ---------------------------------------------------------------------------
// shared policy gate (foreground run_command + background jobs)
// ---------------------------------------------------------------------------

type PolicyGateResult =
  | {
      ok: true
      command: string
      description: string
      dir: string
      cls: ShellClassification
      decisionLabel: string
      decisionSource: string
    }
  | { ok: false; output: string }

/**
 * Every check run_command performs before an execution: argument validation, the *.page.html
 * and vault-mutation guards, workdir resolution, classifyCommand and the approval prompt
 * (including "always allow" persistence). Denials are audited here; the caller only executes.
 */
async function runPolicyGate(
  deps: RunCommandDeps,
  args: Record<string, unknown>,
  ctx: ToolContext,
  vaultDir: string,
): Promise<PolicyGateResult> {
  const command = typeof args.command === 'string' ? args.command.trim() : ''
  if (!command) return { ok: false, output: JSON.stringify({ error: 'command is required.' }) }
  const description =
    typeof args.description === 'string' ? args.description.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
  if (!description || description.toLowerCase() === command.toLowerCase()) {
    return {
      ok: false,
      output: JSON.stringify({
        error:
          'description is required: add one plain-language sentence explaining what this command does and why (for the user — not the raw command). Call run_command again with both command and description.',
        needsDescription: true,
      }),
    }
  }

  if (shellKind() === 'powershell' && hasUnquotedPowerShellChain(command)) {
    return {
      ok: false,
      output: JSON.stringify({
        error:
          "PowerShell (powershell.exe) does not support '&&' or '||'. Use ';' to chain commands (e.g. `npm test; npm run build`) or call run_command separately. Do not use cmd/bash chaining idioms.",
        shell: 'powershell',
        syntax: true,
      }),
    }
  }
  // Interactive pages are not implemented yet; don't let the model write an unsupported
  // *.page.html and then tell the user it created a working page.
  if (/\.page\.html\b/i.test(command)) {
    return {
      ok: false,
      output: JSON.stringify({
        error:
          'Blocked: interactive pages (*.page.html) are managed Flowr pages — never touch them with shell commands. Read or edit a page only with read_page / update_page (or the page_presets flow: create_page), and inspect files with read_file / search_files.',
        blocked: true,
      }),
    }
  }

  const cfg = await deps.repo.getConfig()
  const basePolicy: ShellPolicy = shellPolicyFromConfig(cfg.shell)
  // Per-chat override (5m.8d): only the mode changes; allow/deny lists and timeout stay from flowr.yaml.
  const policy: ShellPolicy = ctx.approvalModeOverride ? { ...basePolicy, mode: ctx.approvalModeOverride } : basePolicy
  const extraRoots = [
    ...(Array.isArray(cfg.files?.roots) ? cfg.files.roots : []),
    ...(ctx.extraRoots ?? []),
  ]
  const work = await resolveAllowedWorkdir(
    vaultDir,
    typeof args.workdir === 'string' ? args.workdir : undefined,
    extraRoots,
    ctx.workspaceRoot,
  )
  if (!work.ok) return { ok: false, output: JSON.stringify({ error: work.error }) }
  // Safety: shell deletion/move inside the vault goes through delete_vault_items so the user
  // confirms in chat. Skipped in `off` mode and when a Code session works in its assigned project
  // folder outside the vault (project files are normal code work, not vault content).
  if (policy.mode !== 'off' && isInsideDir(path.resolve(vaultDir), work.dir)) {
    const mutationReason = vaultMutationCommandReason(command)
    if (mutationReason) {
      await appendShellLog(vaultDir, {
        time: new Date().toISOString(),
        command,
        description,
        cwd: work.dir,
        exit: null,
        decision: 'deny',
        decision_source: 'vault delete guard',
      })
      return {
        ok: false,
        output: JSON.stringify({
          error: `Blocked: ${mutationReason}. run_command cannot delete or move vault files — call delete_vault_items so the user can confirm in the chat (kind "file" for plain files like assets/…).`,
          blocked: true,
        }),
      }
    }
  }

  const trustedRoots = [ctx.workspaceRoot, ...(ctx.extraRoots ?? [])].filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
  const cls = classifyCommand(command, policy, vaultDir, trustedRoots)
  if (cls.decision === 'deny') {
    await appendShellLog(vaultDir, {
      time: new Date().toISOString(),
      command,
      description,
      cwd: work.dir,
      exit: null,
      decision: 'deny',
      decision_source: cls.reason,
    })
    return { ok: false, output: JSON.stringify({ error: `Command denied by policy: ${cls.reason}` }) }
  }

  let decisionLabel: string = cls.decision === 'allow' ? `allow (${policy.mode})` : 'ask'
  if (cls.decision === 'ask') {
    if (typeof ctx.requestApproval !== 'function') {
      return {
        ok: false,
        output: JSON.stringify({ error: 'This command needs approval, but no approval channel is available here — command not run.' }),
      }
    }
    const req = { id: randomUUID(), command, prefix: cls.prefix, description, reason: cls.reason }
    let decision = await ctx.requestApproval(req)
    if (ctx.signal?.aborted) decision = 'deny'
    if (decision === 'deny') {
      await appendShellLog(vaultDir, {
        time: new Date().toISOString(),
        command,
        description,
        cwd: work.dir,
        exit: null,
        decision: 'denied',
        decision_source: 'user denied',
      })
      return { ok: false, output: JSON.stringify({ error: `User denied: ${command}` }) }
    }
    decisionLabel = decision
    if (decision === 'allow_always') {
      try {
        const fresh = await deps.repo.getConfig()
        const allow = [...fresh.shell.allow]
        if (!allow.some((a) => matchesPrefix(cls.prefix, a) || matchesPrefix(a, cls.prefix))) {
          allow.push(cls.prefix)
        }
        await deps.repo.updateConfig({ shell: { allow } })
      } catch {
        /* storing the preference failed — the command still runs this once */
      }
    }
  }

  return {
    ok: true,
    command,
    description,
    dir: work.dir,
    cls,
    decisionLabel,
    decisionSource: cls.decision === 'allow' ? cls.reason : 'user approved',
  }
}

/**
 * `run_command { command, description, workdir?, timeout_s?, background? }` — the Slice 5b shell tool.
 * Approval policy comes from flowr.yaml `shell`; user prompts go through
 * `ctx.requestApproval` supplied by the chat approval bridge.
 */
export function createRunCommandTool(deps: RunCommandDeps): ToolDef {
  return {
    name: 'run_command',
    description:
      `Run a shell command on the user's computer through one deterministic shell: ${shellIdentity()}. ` +
      (shellKind() === 'powershell'
        ? 'Use PowerShell syntax for every command (single- or multi-line): `;` to chain, `$LASTEXITCODE`, `$env:NAME`; cmd/bash idioms like `&&`, `||`, `2>nul`, `dir /b` fail. '
        : 'Use POSIX sh syntax (`;`, `&&`, `$VAR`, newlines). ') +
      'Use it for coding, git, tests, builds and processes — prefer read_file/search_files/edit_file/write_file/list_files for reading, searching and editing files, and never use it to inspect vault content/assets (use the vault tools). Default workdir is the project root in Code sessions (otherwise the vault root). Always pass a non-interactive command (stdin is closed; interactive prompts time out and are killed). workdir is relative to the default directory (or absolute) and must stay inside the vault, the assigned project root, your home folder or another allowed folder. For long-running commands (dev servers, watchers, downloads) pass background: true — the tool returns immediately with a job id, pid and log file; check it with list_processes, stop it with stop_process, and do NOT wait for it. REQUIRED: pass a `description` — one plain-language sentence for a non-programmer explaining what this command does and why; it is shown to the user before approval and in the step list (never put the raw command or jargon in it). Commands may require the user\'s approval based on their shell policy; a denial returns an error — do not retry the same denied command, tell the user it was denied.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The shell command to run.' },
        description: {
          type: 'string',
          description:
            'Required. One plain-language sentence explaining what this command does and why, written for a non-programmer (e.g. "Checks whether yt-dlp is already installed"). Shown to the user before approval and in the step list.',
        },
        workdir: {
          type: 'string',
          description:
            'Optional working directory. Relative paths resolve against the project root in Code sessions (otherwise the vault root); the folder must be inside the vault, the assigned project root, your home folder or another allowed folder.',
        },
        timeout_s: {
          type: 'number',
          description: 'Optional timeout in seconds (1–600) for foreground commands. Defaults to the shell policy timeout. Ignored when background is true.',
        },
        background: {
          type: 'boolean',
          description:
            'Optional. When true the command runs in the background without waiting (dev servers, watchers, long jobs): run_command returns a job id, pid and log file and the job runs until it exits or is stopped. Check on it with list_processes and stop it with stop_process.',
        },
      },
      required: ['command', 'description'],
      additionalProperties: false,
    },
    capability: 'shell',
    parallelSafe: false,
    approvalGated: true,
    execute: async (args, ctx) => {
      const vaultDir = ctx.vaultDir
      if (!vaultDir) return JSON.stringify({ error: 'No vault is open — run_command cannot start.' })

      const gate = await runPolicyGate(deps, args, ctx, vaultDir)
      if (!gate.ok) return gate.output
      const { command, description, dir, decisionLabel, decisionSource } = gate

      if (args.background === true) {
        const started = startBackgroundJob(vaultDir, {
          command,
          cwd: dir,
          env: sanitizedEnv(),
          ...(ctx.chatId ? { chatId: ctx.chatId } : {}),
          onExit: (job) => {
            const s = Date.parse(job.startedAt)
            const e = job.endedAt ? Date.parse(job.endedAt) : NaN
            void appendShellLog(vaultDir, {
              time: new Date().toISOString(),
              command,
              description,
              cwd: dir,
              exit: job.exitCode,
              decision: decisionLabel,
              decision_source: decisionSource,
              background: true,
              job_id: job.id,
              ...(Number.isFinite(s) && Number.isFinite(e) ? { duration_ms: Math.max(0, e - s) } : {}),
            })
          },
        })
        if (!started.ok) {
          await appendShellLog(vaultDir, {
            time: new Date().toISOString(),
            command,
            description,
            cwd: dir,
            exit: null,
            decision: 'error',
            decision_source: started.error,
            background: true,
          })
          return JSON.stringify({ error: started.error })
        }
        const job = started.job
        const startLogWarn = await appendShellLog(vaultDir, {
          time: new Date().toISOString(),
          command,
          description,
          cwd: dir,
          exit: null,
          decision: decisionLabel,
          decision_source: decisionSource,
          background: true,
          job_id: job.id,
        })
        return JSON.stringify({
          id: job.id,
          pid: job.pid,
          status: job.status,
          log: job.logPath,
          hint: `Started in the background. Use list_processes to check its status, read ${job.logPath} for output, and stop_process with id "${job.id}" to stop it.`,
          ...(startLogWarn ? { log_warning: startLogWarn } : {}),
        })
      }

      const policy: ShellPolicy = shellPolicyFromConfig((await deps.repo.getConfig()).shell)
      const rawTimeout = typeof args.timeout_s === 'number' && Number.isFinite(args.timeout_s) ? args.timeout_s : policy.timeout_s
      const timeout_s = Math.min(600, Math.max(1, Math.round(rawTimeout)))

      const startedAt = Date.now()
      const res = await runShellCommand({
        command,
        cwd: dir,
        timeoutMs: timeout_s * 1000,
        signal: ctx.signal,
        vaultDir,
        ...(ctx.chatId ? { chatId: ctx.chatId } : {}),
      })
      const logWarn = await appendShellLog(vaultDir, {
        time: new Date().toISOString(),
        command,
        description,
        cwd: dir,
        exit: res.exit_code,
        decision: decisionLabel,
        decision_source: decisionSource,
        duration_ms: Date.now() - startedAt,
        ...(res.timed_out ? { timed_out: true } : {}),
        ...(res.truncated ? { truncated: true } : {}),
      })
      const out: Record<string, unknown> = { ...res }
      if (res.timed_out) {
        // Explain the timeout in the result so the model (and the steps UI) can react sensibly.
        out.note = `The command did not finish within ${timeout_s}s and was stopped. For long-running processes (servers, watchers, builds) pass background: true, or raise timeout_s (max 600).`
      }
      return JSON.stringify(logWarn ? { ...out, log_warning: logWarn } : out)
    },
  }
}

export interface ProcessToolsDeps {
  repo: Pick<VaultRepo, 'getConfig'>
}

const MAX_LISTED_COMMAND_CHARS = 120

function truncateCommand(command: string): string {
  const oneLine = command.replace(/\s+/g, ' ').trim()
  return oneLine.length > MAX_LISTED_COMMAND_CHARS ? `${oneLine.slice(0, MAX_LISTED_COMMAND_CHARS - 1)}…` : oneLine
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return mins ? `${hours}h ${mins}m` : `${hours}h`
}

/**
 * `list_processes {}` and `stop_process { id }` — background job tools (Slice 5m.7c).
 * Returned in that order; the parent registers them alongside run_command.
 */
export function createProcessTools(_deps: ProcessToolsDeps): ToolDef[] {
  const listProcesses: ToolDef = {
    name: 'list_processes',
    description:
      'List the background commands started with run_command { background: true } for this vault: job id, status (running/exited/stopped/killed), command, start time and elapsed/duration, exit code for finished jobs and the log file with the output. Use it to check on a background job instead of re-running it.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    capability: 'shell',
    parallelSafe: true,
    approvalGated: false,
    execute: async (_args, ctx) => {
      const vaultDir = ctx.vaultDir
      if (!vaultDir) return JSON.stringify({ error: 'No vault is open — list_processes cannot list jobs.' })
      const jobs = listJobs(vaultDir)
      if (!jobs.length) return 'No background jobs.'
      const now = Date.now()
      const lines: string[] = [`Background jobs (${jobs.length}):`, '']
      jobs.forEach((job, i) => {
        const startMs = Date.parse(job.startedAt)
        const start = Number.isFinite(startMs) ? startMs : now
        const running = job.status === 'running'
        const endRaw = job.endedAt ? Date.parse(job.endedAt) : now
        const end = Number.isFinite(endRaw) ? endRaw : now
        const timing = running ? `running for ${formatDuration(now - start)}` : `took ${formatDuration(end - start)}`
        const exit = running ? '' : ` exit=${job.exitCode === null ? 'unknown' : job.exitCode}`
        lines.push(`${i + 1}. [${job.status}] id=${job.id} pid=${job.pid}${exit} — ${timing}`)
        lines.push(`   command: ${truncateCommand(job.command)}`)
        lines.push(`   started: ${job.startedAt}${job.endedAt ? ` · ended: ${job.endedAt}` : ''}`)
        lines.push(`   workdir: ${job.workdir}`)
        lines.push(`   log: ${job.logPath}`)
        lines.push('')
      })
      lines.push('Use stop_process with an id to stop a running job. Read the log file (vault-relative path above) to see its output.')
      return lines.join('\n')
    },
  }

  const stopProcess: ToolDef = {
    name: 'stop_process',
    description:
      'Stop a background job started with run_command { background: true } (and its whole process tree). Pass the job id from list_processes or from the run_command background result. Output written so far stays in the job log file.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Job id of the background process to stop (from list_processes or the run_command background result).' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    capability: 'shell',
    parallelSafe: false,
    approvalGated: false,
    execute: async (args, ctx) => {
      const vaultDir = ctx.vaultDir
      if (!vaultDir) return JSON.stringify({ error: 'No vault is open — stop_process cannot stop a job.' })
      const id = typeof args.id === 'string' ? args.id.trim() : ''
      if (!id) return JSON.stringify({ error: 'id is required: pass the job id shown by list_processes.' })
      const res = stopJob(vaultDir, id)
      if (!res.ok) {
        if (res.error === 'unknown job') {
          return JSON.stringify({ error: `Unknown job: ${id}. Use list_processes to see the current background jobs.` })
        }
        if (res.error === 'not running') {
          const status = res.job ? res.job.status : 'not running'
          return JSON.stringify({ error: `Job ${id} is not running (status: ${status}).`, status })
        }
        return JSON.stringify({ error: `Could not stop job ${id}: ${res.error ?? 'unknown error'}.` })
      }
      const job = res.job
      if (!job) return JSON.stringify({ error: `Could not stop job ${id}.` })
      return `Stopped job ${id} (pid ${job.pid}). Output so far is in ${job.logPath}.`
    },
  }

  return [listProcesses, stopProcess]
}
