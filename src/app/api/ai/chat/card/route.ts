import { isValidToolCardRecord } from '@/lib/chat/toolCards'
import { getVault } from '@/lib/vault/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

/** POST /api/ai/chat/card — persist a resolved in-chat card summary (questionnaire / deletion). */
export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {}
  try {
    const j = (await req.json()) as unknown
    if (j && typeof j === 'object' && !Array.isArray(j)) body = j as Record<string, unknown>
  } catch {
    return json({ error: 'Invalid JSON body.' }, 400)
  }
  const chatId = typeof body.chatId === 'string' ? body.chatId.trim() : ''
  const card = body.card
  if (!chatId) return json({ error: 'chatId is required.' }, 400)
  if (!isValidToolCardRecord(card)) return json({ error: 'Invalid card record.' }, 400)
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    await svc.repo.appendChatCard(chatId, card)
    return json({ ok: true })
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400)
  }
}
