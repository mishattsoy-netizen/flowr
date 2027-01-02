/**
 * Agent engine contracts — see docs/agent-loop.md §2.
 *
 * One agent, one tool-calling loop. Everything under src/lib/agent is server-side
 * (never imported by React components).
 */

/** A single prior exchange restored from a chat transcript. Text only. */
export interface AgentHistoryItem {
  role: 'user' | 'assistant'
  content: string
  /** Rehydrated multimodal parts for earlier user turns (images/videos/PDFs). */
  attachments?: import('./models/types').ModelAttachment[]
}

export interface AgentTurn {
  prompt: string
  /** Legacy image shortcut (kept for compatibility); prefer `attachments`. */
  images?: { mime: string; data: Buffer }[]
  /** Multimodal attachments for this turn (images/videos only — text/PDF are inlined in `prompt`). */
  attachments?: import('./models/types').ModelAttachment[]
  history?: AgentHistoryItem[]
  chatId?: string
  signal?: AbortSignal
  /** Model calls allowed for this turn; 0 = unlimited. Defaults to the engine config. */
  maxHops?: number
  /** Reasoning effort for models that accept it (5.9b). */
  effort?: import('./models/types').EffortLevel | null
  /** Thinking on/off for reasoning models (5.9b). */
  thinking?: boolean
  /** Caller already sent the initial status (e.g. "Loading local model"). */
  suppressInitialStatus?: boolean
  /** Warn when no first token arrives after this many ms (0 = disabled, e.g. local prompt processing). */
  slowFirstTokenMs?: number
  context?: {
    vaultDir?: string
    /** Approval bridge for guarded tools (run_command) — resolves once the user decides. */
    approved?: (req: ApprovalRequest) => Promise<ApprovalDecision>
    /** Per-chat shell approval mode override (5m.8d) — replaces flowr.yaml `shell.mode` for this turn. */
    approvalMode?: import('./shell/policy').ShellMode
    /** Code sessions: the assigned project root — file paths resolve here and shell workdir defaults here. */
    workspaceRoot?: string
    /** Extra trusted roots for this turn (the assigned project root), merged with config files.roots. */
    extraRoots?: string[]
    /** Chat sessions: file tools may only touch the selected vault (no home folder or extra roots). */
    vaultOnly?: boolean
    /** Registered tools (including deferred catalog names) for discovery tools. */
    toolRegistry?: unknown
    /** Real session mode for this turn. */
    sessionMode?: 'chat' | 'code'
    /** Mid-turn user notes (steer) queued since the last hop boundary — drained before each model call. */
    drainSteer?: () => string[]
    /** Workspace snapshot block injected into the Code system prompt. */
    workspaceBlock?: string | null
    /** All allowed tool names for prompt rule gating (before deferral). */
    allToolNames?: string[]
    /** Names hidden behind the deferred catalog. */
    deferredToolNames?: string[]
    }
}

export type AgentEvent =
  | { type: 'status'; label: string; progress?: boolean }
  | { type: 'progress'; phase: 'load' | 'prompt'; pct: number }
  | { type: 'text'; delta: string; hop?: number }
  | { type: 'retry_reset' }
  /** The user steered this running turn: a mid-turn note arrived and was added to the conversation. */
  | { type: 'steer'; text: string }
  | { type: 'thinking'; delta: string }
  | { type: 'tool_call'; id: string; name: string; args: unknown; hop?: number }
  | { type: 'tool_result'; id: string; name: string; ok: boolean; summary: string; detail?: string; hop?: number }
  | {
      type: 'plan'
      steps?: import('./plan').PlanStep[]
      phases?: import('./plan').PlanPhase[]
      explanation?: string
      change?: string
    }
  | { type: 'ui'; action: UiAction }
  | { type: 'usage'; promptTokens: number; completionTokens: number; cachedPromptTokens?: number }
  | { type: 'compressed'; messagesCovered: number; tokensBefore: number; tokensAfter: number }
  | { type: 'done'; text: string; steps: number; aborted?: boolean }
  | {
      type: 'error'
      message: string
      provider?: string
      status?: number
      retryable?: boolean
      retryAfterMs?: number
      code?: string
    }

/** Client-side surface action requested by a tool (e.g. open_in_split, 5m.7c). */
export type UiActionTarget =
  | { kind: 'note' | 'canvas' | 'page'; path?: string; title?: string }
  | { kind: 'skill'; name: string }
  | { kind: 'file'; path: string; title?: string }
  | { kind: 'diff'; path: string; title?: string }
  | { kind: 'preview'; url?: string }

export type UiAction =
  | { kind: 'open_in_split'; target: UiActionTarget; keep?: boolean }
  | { kind: 'close_split' }
  | { kind: 'set_split'; mode: 'split' | 'single' }

export interface AgentEngine {
  stream(turn: AgentTurn): AsyncIterable<AgentEvent>
}

/** What a model provider is sent for each tool (JSON Schema parameters). */
export interface ToolSchema {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export type ApprovalDecision = 'allow_once' | 'allow_always' | 'deny'

export interface ApprovalRequest {
  id: string
  command: string
  /** First tokens of the command, e.g. "git status" — what "Always allow" stores. */
  prefix: string
  /** Plain-language one-line explanation of what the command does and why (from the model). */
  description?: string
  reason?: string
  /** Card headline override (e.g. "Write this file outside the vault?"). Default: "Run this command?". */
  title?: string
  /** Small hint line under the command box. Default: the shell hint ("Runs inside your vault folder…"). */
  note?: string
  /** False hides the "Always allow" button (one-off actions like writing an external file). Default: true. */
  allowAlways?: boolean
}

/** Runtime handed to every tool's execute(). */
export interface ToolContext {
  vaultDir?: string
  signal?: AbortSignal
  chatId?: string
  requestApproval?: (req: ApprovalRequest) => Promise<ApprovalDecision>
  emit?: (event: AgentEvent) => void
  /** Per-chat shell approval mode override (5m.8d) — takes precedence over flowr.yaml `shell.mode`. */
  approvalModeOverride?: import('./shell/policy').ShellMode
  /** Code sessions: assigned project root — relative file paths resolve here and shell workdir defaults here. */
  workspaceRoot?: string
  /** Extra trusted roots for this turn (assigned project root), merged with config files.roots. */
  extraRoots?: string[]
  /** Chat sessions: file tools may only touch the selected vault (no home folder or extra roots). */
  vaultOnly?: boolean
}

/**
 * A tool the loop can call. `execute` always returns text (the tool result the
 * model sees); it may also return `{ error: string }` JSON to signal failure.
 * The loop catches throws/timeouts and turns them into error text as well.
 */
export interface ToolDef extends ToolSchema {
  execute(args: Record<string, unknown>, ctx: ToolContext): Promise<string>
  /** Capability gate: the tool is only registered when the agent preset enables it. */
  capability?: 'web' | 'shell' | 'app' | 'mcp' | 'skills' | 'plugins' | 'routines' | 'delegation'
  /** True only for read-only tools — consecutive parallel-safe calls may run together. */
  parallelSafe?: boolean
  /** Per-tool-result character cap override (e.g. read_page/page_kit return full pages) — default 20k. */
  resultCapChars?: number
  /** Per-call timeout; defaults to the engine config (30s). */
  timeoutMs?: number
  /**
   * The tool can block on a user approval (run_command). The loop still races abort,
   * but does not apply its generic tool timeout — the tool enforces its own command timeout.
   */
  approvalGated?: boolean
}
