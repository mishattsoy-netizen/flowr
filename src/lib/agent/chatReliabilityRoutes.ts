import { getApprovalBridge, type ApprovalBridge } from './approvalBridge'
import { getTurnSessionRegistry, type TurnSessionRegistry } from './sessions'
import { discardTurnJournal, listRecoveredTurns, recoverTurnJournal, turnJournalExists } from './turnJournal'
import { parseChatTurns } from '@/lib/chat/transcript'
import { getVault as getVaultService, type VaultService } from '@/lib/vault/service'

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' }

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS })
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = (await req.json()) as unknown
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export interface StopRouteDeps {
  sessions?: TurnSessionRegistry
  bridge?: ApprovalBridge
  getVault?: () => Promise<VaultService | null>
}

/** POST /api/ai/chat/stop — { chatId?, turnId? } aborts exactly that turn and denies its approvals. */
export function createStopHandler(deps: StopRouteDeps = {}) {
  return async function POST(req: Request): Promise<Response> {
    const body = await readJson(req)
    if (!body) return json({ error: 'Request body must be a JSON object.' }, 400)
    const chatId = typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : null
    const turnId = typeof body.turnId === 'string' && body.turnId.trim() ? body.turnId.trim() : null
    if (!chatId && !turnId) return json({ error: 'Pass chatId or turnId.' }, 400)
    const sessions = deps.sessions ?? getTurnSessionRegistry()
    const session = sessions.stop({ chatId, turnId })
    if (!session) return json({ ok: true, stopped: false })
    if (session.approvalIds.size) {
      const bridge = deps.bridge ?? getApprovalBridge()
      bridge.denyAll(session.approvalIds)
      session.approvalIds.clear()
    }
    // Wait briefly for the aborted turn to persist its stopped message and discard its journal.
    // The client uses this response as the cue to re-check interrupted notices, so returning
    // before cleanup would flash a false "interrupted reply" warning after a normal Stop.
    if (session.chatId) {
      try {
        const vault = await (deps.getVault ?? getVaultService)()
        if (vault) {
          const deadline = Date.now() + 2200
          while (turnJournalExists(vault.vaultDir, session.chatId) && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 40))
          }
        }
      } catch {
        /* cleanup wait is best-effort */
      }
    }
    return json({ ok: true, stopped: true, chatId: session.chatId, turnId: session.turnId })
  }
}

export interface JournalRouteDeps {
  getVault?: () => Promise<VaultService | null>
}

/** GET /api/ai/chat/journal?chatId=… (or ?all=1) — dirty/partial turns for recovery cards. */
export function createJournalGetHandler(deps: JournalRouteDeps = {}) {
  const getVault = deps.getVault ?? getVaultService
  return async function GET(req: Request): Promise<Response> {
    const vault = await getVault()
    if (!vault) return json({ error: 'No vault is open — open a vault first.' }, 400)
    const { repo, vaultDir } = vault
    const url = new URL(req.url)
    if (url.searchParams.get('all') === '1') {
      return json({ turns: listRecoveredTurns(vaultDir) })
    }
    const chatId = url.searchParams.get('chatId')?.trim() ?? ''
    if (!chatId) return json({ error: 'chatId is required.' }, 400)
    const turn = recoverTurnJournal(vaultDir, chatId)
    if (!turn) return json({ turn: null })
    // Crash after the transcript was written but before the journal file was removed: not dirty.
    if (turn.done) {
      try {
        const chat = await repo.getChat(chatId)
        if (chat) {
          const turns = parseChatTurns(chat.body)
          const lastAssistant = [...turns].reverse().find((t) => t.role === 'assistant')
          if (lastAssistant && lastAssistant.content.trim() === turn.text.trim()) {
            discardTurnJournal(vaultDir, chatId)
            return json({ turn: null })
          }
        }
      } catch {
        // keep the recovered turn
      }
    }
    return json({ turn })
  }
}

/** DELETE /api/ai/chat/journal?chatId=… or POST { chatId } — discard a recovered turn. */
export function createJournalDiscardHandler(deps: JournalRouteDeps = {}) {
  const getVault = deps.getVault ?? getVaultService
  const run = async (chatId: string): Promise<Response> => {
    if (!chatId) return json({ error: 'chatId is required.' }, 400)
    const vault = await getVault()
    if (!vault) return json({ error: 'No vault is open — open a vault first.' }, 400)
    discardTurnJournal(vault.vaultDir, chatId)
    return json({ ok: true })
  }
  return {
    async DELETE(req: Request): Promise<Response> {
      const chatId = new URL(req.url).searchParams.get('chatId')?.trim() ?? ''
      return run(chatId)
    },
    async POST(req: Request): Promise<Response> {
      const body = await readJson(req)
      const chatId = typeof body?.chatId === 'string' ? body.chatId.trim() : ''
      return run(chatId)
    },
  }
}
