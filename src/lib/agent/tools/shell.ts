import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { ToolDef } from '../engine'
import { KNOWN_KEY_NAMES } from '@/lib/vault/env'
import { trackProcess, untrackProcess } from '../processRegistry'
import type { VaultRepo } from '@/lib/vault/repo'
import {
  classifyCommand,
  matchesPrefix,
  resolveWorkdir,
  shellPolicyFromConfig,
  vaultMutationCommandReason,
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
      // On Windows cmd.exe silently does nothing for multi-line double-quoted commands (e.g.
      // `python -c "..."` scripts) while exiting 0. Route multi-line commands through PowerShell,
      // which preserves newlines inside quoted arguments.
            if (isWin && (opts.command.includes('\n') || opts.command.includes('\r'))) {
        child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', opts.command], {
          cwd: opts.cwd,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        })
      } else {
        // shell: true runs `cmd /c` on Windows and `/bin/sh -c` elsewhere with correct quoting.
        child = spawn(opts.command, {
          shell: true,
          cwd: opts.cwd,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        })
      }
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
}

async function appendShellLog(vaultDir: string, entry: AuditEntry): Promise<void> {
  try {
    const dir = path.join(vaultDir, '.flowr', 'logs')
    await fs.mkdir(dir, { recursive: true })
    await fs.appendFile(path.join(dir, 'shell.log'), `${JSON.stringify(entry)}\n`, 'utf8')
  } catch {
    /* audit logging must never break the tool */
  }
}

/** Verify the resolved workdir exists and its real path is still inside the vault (symlink jail). */
async function realWorkdirInsideVault(vaultDir: string, dir: string): Promise<{ ok: true; dir: string } | { ok: false; error: string }> {
  try {
    const realRoot = await fs.realpath(vaultDir)
    const realDir = await fs.realpath(dir)
    const rel = path.relative(realRoot, realDir)
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return { ok: false, error: 'workdir must stay inside the vault.' }
    }
    const st = await fs.stat(realDir)
    if (!st.isDirectory()) return { ok: false, error: 'workdir is not a directory.' }
    return { ok: true, dir: realDir }
  } catch {
    return { ok: false, error: 'workdir does not exist.' }
  }
}

export interface RunCommandDeps {
  repo: Pick<VaultRepo, 'getConfig' | 'updateConfig'>
  /** Override head/tail? (tests use the exported defaults) */
  headBytes?: number
  tailBytes?: number
}

/**
 * `run_command { command, workdir?, timeout_s? }` — the Slice 5b shell tool.
 * Approval policy comes from flowr.yaml `shell`; user prompts go through
 * `ctx.requestApproval` supplied by the chat approval bridge.
 */
export function createRunCommandTool(deps: RunCommandDeps): ToolDef {
  return {
    name: 'run_command',
    description:
      'Run a shell command on the user\'s computer inside the vault folder (cmd on Windows, /bin/sh elsewhere). Use it for coding, git, tests and inspecting files with real tools — NOT for vault content or assets: to list/read/verify notes, tasks, chats or memories use list_content/search_content/read_content/list_tasks/list_chats; to check or copy files under assets/ use list_vault_assets/copy_asset. Always pass a non-interactive command (stdin is closed; interactive prompts time out and are killed). workdir is relative to the vault root and must stay inside it. REQUIRED: pass a `description` — one plain-language sentence for a non-programmer explaining what this command does and why; it is shown to the user before approval and in the step list (never put the raw command or jargon in it). Commands may require the user\'s approval based on their shell policy; a denial returns an error — do not retry the same denied command, tell the user it was denied.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The shell command to run.' },
        description: {
          type: 'string',
          description:
            'Required. One plain-language sentence explaining what this command does and why, written for a non-programmer (e.g. "Checks whether yt-dlp is already installed"). Shown to the user before approval and in the step list.',
        },
        workdir: { type: 'string', description: 'Optional working directory inside the vault, relative to the vault root.' },
        timeout_s: { type: 'number', description: 'Optional timeout in seconds (1–600). Defaults to the shell policy timeout.' },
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
      const command = typeof args.command === 'string' ? args.command.trim() : ''
      if (!command) return JSON.stringify({ error: 'command is required.' })
      const description =
        typeof args.description === 'string' ? args.description.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
      if (!description || description.toLowerCase() === command.toLowerCase()) {
        return JSON.stringify({
          error:
            'description is required: add one plain-language sentence explaining what this command does and why (for the user — not the raw command). Call run_command again with both command and description.',
          needsDescription: true,
        })
      }

      // Interactive pages are not implemented yet; don't let the model write an unsupported
      // *.page.html and then tell the user it created a working page.
      if (/\.page\.html\b/i.test(command)) {
        return JSON.stringify({
          error:
            'Blocked: interactive pages (*.page.html) are not implemented in Flowr yet — do not create them. Tell the user this feature is not available yet and offer a normal Markdown note instead.',
          blocked: true,
        })
      }

      // Safety: shell deletion/move is blocked inside the vault so it can never bypass the
      // in-chat delete confirmation card (delete_vault_items).
      const mutationReason = vaultMutationCommandReason(command)
      if (mutationReason) {
        await appendShellLog(vaultDir, {
          time: new Date().toISOString(),
          command,
          description,
          cwd: vaultDir,
          exit: null,
          decision: 'deny',
          decision_source: 'vault delete guard',
        })
        return JSON.stringify({
          error: `Blocked: ${mutationReason}. run_command cannot delete or move vault files — use delete_vault_items so the user can confirm in the chat.`,
          blocked: true,
        })
      }

      const policy: ShellPolicy = shellPolicyFromConfig((await deps.repo.getConfig()).shell)
      const work = resolveWorkdir(vaultDir, typeof args.workdir === 'string' ? args.workdir : undefined)
      if (!work.ok) return JSON.stringify({ error: work.error })
      const real = await realWorkdirInsideVault(vaultDir, work.dir)
      if (!real.ok) return JSON.stringify({ error: real.error })

      const rawTimeout = typeof args.timeout_s === 'number' && Number.isFinite(args.timeout_s) ? args.timeout_s : policy.timeout_s
      const timeout_s = Math.min(600, Math.max(1, Math.round(rawTimeout)))

      const cls = classifyCommand(command, policy)
      if (cls.decision === 'deny') {
        await appendShellLog(vaultDir, {
          time: new Date().toISOString(),
          command,
          description,
          cwd: real.dir,
          exit: null,
          decision: 'deny',
          decision_source: cls.reason,
        })
        return JSON.stringify({ error: `Command denied by policy: ${cls.reason}` })
      }

      let decisionLabel: string = cls.decision === 'allow' ? `allow (${policy.mode})` : 'ask'
      if (cls.decision === 'ask') {
        if (typeof ctx.requestApproval !== 'function') {
          return JSON.stringify({ error: 'This command needs approval, but no approval channel is available here — command not run.' })
        }
        const req = { id: randomUUID(), command, prefix: cls.prefix, description, reason: cls.reason }
        let decision = await ctx.requestApproval(req)
        if (ctx.signal?.aborted) decision = 'deny'
        if (decision === 'deny') {
          await appendShellLog(vaultDir, {
            time: new Date().toISOString(),
            command,
            description,
            cwd: real.dir,
            exit: null,
            decision: 'denied',
            decision_source: 'user denied',
          })
          return JSON.stringify({ error: `User denied: ${command}` })
        }
        decisionLabel = decision
        if (decision === 'allow_always') {
          try {
            const cfg = await deps.repo.getConfig()
            const allow = [...cfg.shell.allow]
            if (!allow.some((a) => matchesPrefix(cls.prefix, a) || matchesPrefix(a, cls.prefix))) {
              allow.push(cls.prefix)
            }
            await deps.repo.updateConfig({ shell: { allow } })
          } catch {
            /* storing the preference failed — the command still runs this once */
          }
        }
      }

      const startedAt = Date.now()
      const res = await runShellCommand({
        command,
        cwd: real.dir,
        timeoutMs: timeout_s * 1000,
        signal: ctx.signal,
        vaultDir,
        ...(ctx.chatId ? { chatId: ctx.chatId } : {}),
      })
      await appendShellLog(vaultDir, {
        time: new Date().toISOString(),
        command,
        description,
        cwd: real.dir,
        exit: res.exit_code,
        decision: decisionLabel,
        decision_source: cls.decision === 'allow' ? cls.reason : 'user approved',
        duration_ms: Date.now() - startedAt,
        ...(res.timed_out ? { timed_out: true } : {}),
        ...(res.truncated ? { truncated: true } : {}),
      })
      return JSON.stringify(res)
    },
  }
}
