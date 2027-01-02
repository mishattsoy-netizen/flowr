/**
 * Per-chat turn session registry (Slice 5d.1 / 5d.3).
 * Tracks every running/queued chat turn, owns its AbortController and enforces
 * honest concurrency limits: one local GPU turn at a time, a small cloud cap.
 * Server-only singleton in production; tests use `new TurnSessionRegistry()`.
 */

export type TurnKind = 'local' | 'cloud'

export type TurnSessionStatus = 'queued' | 'running' | 'waiting_approval' | 'done' | 'error' | 'aborted'

export interface TurnSession {
  key: string
  chatId: string | null
  turnId: string
  kind: TurnKind
  status: TurnSessionStatus
  /** Aborted by the user's Stop or shutdown. */
  abortController: AbortController
  startedAt: number
  approvalIds: Set<string>
  /** Mid-turn user notes queued by the steer endpoint; the engine drains them at its next hop. */
  steerNotes: string[]
  /** Optional worker summary for the future subagent team panel. */
  workers: number
}

export interface AcquireOptions {
  signal?: AbortSignal
  onQueued?: (label: string) => void
  onStarted?: () => void
}

export interface AcquiredSlot {
  granted: boolean
  queued: boolean
  release: () => void
}

interface Waiter {
  session: TurnSession
  resolve: (slot: AcquiredSlot) => void
  cleanup: () => void
}

export interface SessionRegistryOptions {
  localCap?: number
  cloudCap?: number
  now?: () => number
}

export class SessionBusyError extends Error {
  readonly code = 'busy'
  constructor(chatKey: string) {
    super(`A reply is already running for chat ${chatKey}. Stop it or wait for it to finish.`)
    this.name = 'SessionBusyError'
  }
}

export class TurnSessionRegistry {
  private sessions = new Map<string, TurnSession>()
  private queue: Waiter[] = []
  private leases = new Map<string, () => void>()
  private activeLocal = 0
  private activeCloud = 0
  readonly localCap: number
  readonly cloudCap: number
  private now: () => number

  constructor(opts: SessionRegistryOptions = {}) {
    this.localCap = Math.max(1, opts.localCap ?? 1)
    this.cloudCap = Math.max(1, opts.cloudCap ?? 8)
    this.now = opts.now ?? (() => Date.now())
  }

  private sessionKey(chatId: string | null, turnId: string): string {
    return chatId ? `chat:${chatId}` : `turn:${turnId}`
  }

  /** Register a turn. Throws SessionBusyError when the same chat already has a live session. */
  register(input: { chatId: string | null; turnId: string; kind: TurnKind; workers?: number }): TurnSession {
    const key = this.sessionKey(input.chatId, input.turnId)
    const existing = this.sessions.get(key)
    if (existing && !['done', 'error', 'aborted'].includes(existing.status)) {
      throw new SessionBusyError(key)
    }
    if (input.chatId) {
      for (const s of this.sessions.values()) {
        if (s.chatId === input.chatId && !['done', 'error', 'aborted'].includes(s.status)) {
          throw new SessionBusyError(key)
        }
      }
    }
    const session: TurnSession = {
      key,
      chatId: input.chatId,
      turnId: input.turnId,
      kind: input.kind,
      status: 'queued',
      abortController: new AbortController(),
      startedAt: this.now(),
      approvalIds: new Set(),
      steerNotes: [],
      workers: input.workers ?? 0,
    }
    this.sessions.set(key, session)
    return session
  }

  private capacity(kind: TurnKind): number {
    return kind === 'local' ? this.localCap : this.cloudCap
  }

  private active(kind: TurnKind): number {
    return kind === 'local' ? this.activeLocal : this.activeCloud
  }

  private bump(kind: TurnKind, delta: number): void {
    if (kind === 'local') this.activeLocal += delta
    else this.activeCloud += delta
  }

  private makeRelease(session: TurnSession): () => void {
    let released = false
    return () => {
      if (released) return
      released = true
      this.bump(session.kind, -1)
      this.drain()
    }
  }

  private drain(): void {
    for (let i = 0; i < this.queue.length; i++) {
      const w = this.queue[i]
      const abortSignal = w.session.abortController.signal
      if (abortSignal.aborted) {
        this.queue.splice(i, 1)
        i--
        w.cleanup()
        continue
      }
      if (this.active(w.session.kind) >= this.capacity(w.session.kind)) continue
      this.queue.splice(i, 1)
      i--
      w.cleanup()
      this.bump(w.session.kind, 1)
      w.session.status = 'running'
      const release = this.makeRelease(w.session)
      this.leases.set(w.session.key, release)
      w.resolve({ granted: true, queued: true, release })
    }
  }

  /**
   * Wait for a concurrency slot. Resolves `{granted:false}` when aborted while queued.
   * Always call `release()` exactly once when the turn finishes (safe if called twice).
   */
  acquire(session: TurnSession, opts: AcquireOptions = {}): Promise<AcquiredSlot> {
    const abortSignal = opts.signal ?? session.abortController.signal
    if (abortSignal.aborted || session.abortController.signal.aborted) {
      session.status = 'aborted'
      return Promise.resolve({ granted: false, queued: false, release: () => {} })
    }
    if (this.active(session.kind) < this.capacity(session.kind)) {
      this.bump(session.kind, 1)
      session.status = 'running'
      opts.onStarted?.()
      const release = this.makeRelease(session)
      this.leases.set(session.key, release)
      return Promise.resolve({ granted: true, queued: false, release })
    }
    session.status = 'queued'
    opts.onQueued?.(session.kind === 'local' ? 'Waiting for the active reply to finish…' : 'Waiting for an available slot…')
    return new Promise<AcquiredSlot>((resolve) => {
      let done = false
      const waiter: Waiter = {
        session,
        resolve: (slot) => {
          if (done) return
          done = true
          resolve(slot)
        },
        cleanup: () => {
          abortSignal.removeEventListener('abort', onAbort)
          session.abortController.signal.removeEventListener('abort', onAbort)
        },
      }
      const onAbort = () => {
        if (done) return
        const idx = this.queue.indexOf(waiter)
        if (idx >= 0) this.queue.splice(idx, 1)
        session.status = 'aborted'
        waiter.cleanup()
        waiter.resolve({ granted: false, queued: true, release: () => {} })
      }
      abortSignal.addEventListener('abort', onAbort, { once: true })
      if (session.abortController.signal !== abortSignal) {
        session.abortController.signal.addEventListener('abort', onAbort, { once: true })
      }
      this.queue.push(waiter)
    })
  }

  findByChat(chatId: string): TurnSession | undefined {
    for (const s of this.sessions.values()) {
      if (s.chatId === chatId && !['done', 'error', 'aborted'].includes(s.status)) return s
    }
    return undefined
  }

  findByTurn(turnId: string): TurnSession | undefined {
    for (const s of this.sessions.values()) {
      if (s.turnId === turnId) return s
    }
    return undefined
  }

  /** Abort the turn for a chat (or by turn id). Returns the session that was stopped, if any. */
  stop(target: { chatId?: string | null; turnId?: string | null }): TurnSession | null {
    const session =
      (target.turnId ? this.findByTurn(target.turnId) : undefined) ??
      (target.chatId ? this.findByChat(target.chatId) : undefined)
    if (!session) return null
    if (!['done', 'error', 'aborted'].includes(session.status)) {
      session.status = 'aborted'
      session.abortController.abort()
    }
    return session
  }

  /**
   * Queue a mid-turn note for the running turn of this chat (or turn id).
   * Returns false when nothing is live — the caller should then send a normal message instead.
   */
  steer(target: { chatId?: string | null; turnId?: string | null }, text: string): boolean {
    const note = text.trim()
    if (!note) return false
    const session =
      (target.turnId ? this.findByTurn(target.turnId) : undefined) ??
      (target.chatId ? this.findByChat(target.chatId) : undefined)
    if (!session || ['done', 'error', 'aborted'].includes(session.status)) return false
    session.steerNotes.push(note)
    return true
  }

  /** Take every steer note queued since the last call (the engine calls this at each hop boundary). */
  drainSteer(session: TurnSession): string[] {
    if (!session.steerNotes.length) return []
    return session.steerNotes.splice(0, session.steerNotes.length)
  }

  /** Every still-live session (queued/running/waiting_approval). */
  live(): TurnSession[] {
    return [...this.sessions.values()].filter((s) => !['done', 'error', 'aborted'].includes(s.status))
  }

  /** Stop every active turn (tests / process exit). */
  abortAll(): TurnSession[] {
    const stopped: TurnSession[] = []
    for (const s of this.sessions.values()) {
      if (!['done', 'error', 'aborted'].includes(s.status)) {
        s.status = 'aborted'
        s.abortController.abort()
        stopped.push(s)
      }
    }
    this.queue = []
    return stopped
  }

  /** Mark a session done/error and free its slot. Idempotent; does not abort. */
  finish(session: TurnSession, status: 'done' | 'error' | 'aborted' = 'done'): void {
    if (session.status === 'running') {
      const lease = this.leases.get(session.key)
      this.leases.delete(session.key)
      if (lease) lease()
      else this.bump(session.kind, -1)
    }
    session.status = status
  }

  remove(session: TurnSession): void {
    const lease = this.leases.get(session.key)
    if (lease) lease()
    this.leases.delete(session.key)
    this.sessions.delete(session.key)
  }

  snapshot(): TurnSession[] {
    return [...this.sessions.values()]
  }

  activeCount(kind?: TurnKind): number {
    return kind ? this.active(kind) : this.activeLocal + this.activeCloud
  }

  queuedCount(): number {
    return this.queue.length
  }
}

const GLOBAL_KEY = '__flowrTurnSessionRegistry__'
type GlobalWithRegistry = typeof globalThis & { [GLOBAL_KEY]?: TurnSessionRegistry }

export function getTurnSessionRegistry(): TurnSessionRegistry {
  const g = globalThis as GlobalWithRegistry
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = new TurnSessionRegistry()
  return g[GLOBAL_KEY]
}

/** Test helper: swap/reset the global registry. */
export function setTurnSessionRegistry(registry: TurnSessionRegistry | null): void {
  const g = globalThis as GlobalWithRegistry
  if (registry) g[GLOBAL_KEY] = registry
  else delete g[GLOBAL_KEY]
}
