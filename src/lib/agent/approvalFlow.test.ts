import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createChatHandler } from './chatRoute'
import { createApprovalHandler } from './approvalRoute'
import { createStopHandler } from './chatReliabilityRoutes'
import { ApprovalBridge } from './approvalBridge'
import type { ModelClient, ModelRequest, ModelToolCall } from './models/types'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import type { VaultService } from '@/lib/vault/service'

function scriptedModel(steps: Array<{ text?: string; toolCalls?: ModelToolCall[] }>) {
  let i = 0
  const client: ModelClient = {
    label: 'fake · test',
    async chat(_req: ModelRequest) {
      const step = steps[Math.min(i++, steps.length - 1)]
      return { text: step.text ?? '', toolCalls: step.toolCalls ?? [], finishReason: step.toolCalls?.length ? 'tool_calls' : 'stop' }
    },
  }
  return client
}

const node = (js: string) => `node -e "${js.replace(/"/g, '\\"')}"`

let vaultDir: string
let repo: VaultRepo
let service: VaultService

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-approval-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
  // Default shell mode is now `auto`; these tests exercise the ask/approval path explicitly.
  await repo.updateConfig({ shell: { mode: 'ask' } })
  service = { vaultDir, repo, subscribe: () => () => {}, close: async () => {} } as unknown as VaultService
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

function parseFrames(raw: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  for (const block of raw.split('\n\n')) {
    const line = block.trim()
    if (!line.startsWith('data: ')) continue
    const data = line.slice(6)
    if (data === '[DONE]') continue
    out.push(JSON.parse(data) as Record<string, unknown>)
  }
  return out
}

/** Read the SSE stream incrementally; when an approval_request arrives, answer it through the approval route. */
async function runTurn(opts: {
  body: Record<string, unknown>
  decision?: 'allow_once' | 'allow_always' | 'deny'
  command: string
  description?: string
  stopOnRequest?: boolean
}): Promise<{ frames: Array<Record<string, unknown>>; bridge: ApprovalBridge }> {
  const bridge = new ApprovalBridge()
  const description = opts.description ?? 'Runs a test command for the approval flow.'
  const chat = createChatHandler({
    getVault: async () => service,
    createModel: () => scriptedModel([
      { toolCalls: [{ id: 'tc1', name: 'run_command', arguments: JSON.stringify({ command: opts.command, description }) }] },
      { text: 'Finished the command.' },
    ]),
    readEnv: () => ({}),
    engineOptions: { retryDelaysMs: [1, 1] },
    approvalBridge: bridge,
  })
  const approve = createApprovalHandler({ bridge })
  const ctrl = new AbortController()
  const req = new Request('http://localhost/api/ai/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: 'run it', sessionMode: 'code', ...opts.body }),
    signal: ctrl.signal,
  })
  const res = await chat(req)
  expect(res.status).toBe(200)
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let raw = ''
  let answered = false
  for (;;) {
    const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true as const }))
    if (done) break
    const chunk = decoder.decode(value, { stream: true })
    raw += chunk
    buf += chunk
    let idx: number
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      const line = block.trim()
      if (!line.startsWith('data: ')) continue
      const data = line.slice(6)
      if (data === '[DONE]') continue
      const frame = JSON.parse(data) as Record<string, unknown>
      if (frame.type === 'approval_request' && !answered) {
        answered = true
        if (opts.stopOnRequest) {
          // Explicit Stop aborts the turn and denies its pending approval (page disconnect alone
          // now keeps the turn alive so the UI can re-attach).
          const latest = await repo.listChats()
          const chatId = latest[latest.length - 1]?.id
          const stop = createStopHandler({ bridge })
          await stop(
            new Request('http://localhost/api/ai/chat/stop', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ chatId }),
            }),
          )
        } else {
          const latest = await repo.listChats()
          const ownerChatId = latest[latest.length - 1]?.id ?? ''
          const r = await approve(
            new Request('http://localhost/api/ai/chat/approval', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: frame.id, chatId: ownerChatId, decision: opts.decision ?? 'allow_once' }),
            }),
          )
          expect(r.status).toBe(200)
        }
      }
    }
  }
  return { frames: parseFrames(raw), bridge }
}

describe('run_command approval bridge (chat route + approval route)', () => {
  it('ask mode: approval card request → Run once → command runs and output reaches the model', async () => {
    const cmd = node("process.stdout.write('approved-ok')")
    const { frames, bridge } = await runTurn({ body: {}, decision: 'allow_once', command: cmd })

    const request = frames.find((f) => f.type === 'approval_request')
    expect(request).toMatchObject({
      command: cmd,
      prefix: 'node -e',
      description: 'Runs a test command for the approval flow.',
    })
    expect(typeof request?.id).toBe('string')
    expect(frames.find((f) => f.type === 'approval_resolved')).toMatchObject({ id: request?.id, decision: 'allow_once' })

    const call = frames.find((f) => f.type === 'tool_call')
    expect(call).toMatchObject({ name: 'run_command' })
    const result = frames.find((f) => f.type === 'tool_result')
    expect(result).toMatchObject({ name: 'run_command', ok: true })
    const detail = JSON.parse(String(result?.detail))
    expect(detail).toMatchObject({ exit_code: 0, stdout: 'approved-ok', truncated: false })
    expect(frames.find((f) => f.type === 'done')).toBeTruthy()
    expect(bridge.pendingCount()).toBe(0)

    const log = await fs.readFile(path.join(vaultDir, '.flowr', 'logs', 'shell.log'), 'utf8')
    const entry = JSON.parse(log.trim().split('\n')[0])
    expect(entry).toMatchObject({ command: cmd, exit: 0, decision: 'allow_once' })
  }, 20_000)

  it('deny returns a user-denied tool result and never runs the command', async () => {
    const marker = path.join(vaultDir, 'denied-marker.txt')
    const cmd = node(`require('fs').writeFileSync(${JSON.stringify(marker)}, 'x')`)
    const { frames } = await runTurn({ body: {}, decision: 'deny', command: cmd })
    const result = frames.find((f) => f.type === 'tool_result')
    expect(result).toMatchObject({ name: 'run_command', ok: false })
    expect(String(result?.detail)).toMatch(/User denied/)
    await expect(fs.access(marker)).rejects.toThrow()
    const log = await fs.readFile(path.join(vaultDir, '.flowr', 'logs', 'shell.log'), 'utf8')
    expect(JSON.parse(log.trim().split('\n')[0])).toMatchObject({ decision: 'denied' })
  }, 20_000)

  it('Stop while waiting resolves the pending approval as deny and clears it', async () => {
    const { bridge, frames } = await runTurn({ body: {}, command: node("process.stdout.write('never')"), stopOnRequest: true })
    expect(bridge.pendingCount()).toBe(0)
    expect(frames.find((f) => f.type === 'approval_resolved')).toMatchObject({ decision: 'deny' })
    expect(frames.find((f) => f.type === 'done')).toMatchObject({ aborted: true })
    const log = await fs.readFile(path.join(vaultDir, '.flowr', 'logs', 'shell.log'), 'utf8').catch(() => '')
    if (log.trim()) expect(log).toMatch(/denied/)
  }, 20_000)

  it('allowlist mode runs listed programs without emitting an approval request', async () => {
    await repo.updateConfig({ shell: { mode: 'allowlist', allow: ['node'] } })
    const cmd = node("process.stdout.write('silent-ok')")
    const { frames } = await runTurn({ body: {}, command: cmd })
    expect(frames.find((f) => f.type === 'approval_request')).toBeUndefined()
    const result = frames.find((f) => f.type === 'tool_result')
    expect(result).toMatchObject({ name: 'run_command', ok: true })
    expect(JSON.parse(String(result?.detail)).stdout).toBe('silent-ok')
  }, 20_000)

  it('Light preset does not register run_command (capability gate)', async () => {
    const { frames } = await runTurn({ body: { agentPreset: 'light' }, command: 'echo hi' })
    expect(frames.find((f) => f.type === 'approval_request')).toBeUndefined()
    const result = frames.find((f) => f.type === 'tool_result')
    expect(result).toMatchObject({ ok: false })
    expect(String(result?.detail)).toMatch(/Unknown tool "run_command"|run_command/)
  }, 20_000)
})
