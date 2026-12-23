import { getVault } from '@/lib/vault/service';
import { parseChatTurns } from '@/lib/chat/transcript';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/**
 * POST /api/ai/chat/variant — switch the active reply variant of an assistant turn (Slice 5k.6).
 * Body: { chatId, turnIndex, activeVariant }. Re-mirrors the chosen variant onto the turn on disk.
 */
export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try {
    const j = (await req.json()) as unknown;
    if (j && typeof j === 'object' && !Array.isArray(j)) body = j as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid JSON body.' }, 400);
  }
  const chatId = typeof body.chatId === 'string' ? body.chatId.trim() : '';
  const turnIndex = typeof body.turnIndex === 'number' ? body.turnIndex : -1;
  const activeVariant = typeof body.activeVariant === 'number' ? body.activeVariant : -1;
  if (!chatId) return json({ error: 'chatId is required.' }, 400);
  if (turnIndex < 0) return json({ error: 'turnIndex is required.' }, 400);
  if (activeVariant < 0) return json({ error: 'activeVariant is required.' }, 400);
  try {
    const svc = await getVault();
    if (!svc) return json({ error: 'No vault is open.' }, 400);
    const chat = await svc.repo.getChat(chatId);
    if (!chat) return json({ error: 'Chat not found.' }, 404);
    const turn = parseChatTurns(chat.body)[turnIndex];
    const variants = turn?.role === 'assistant' ? turn.meta?.variants : undefined;
    if (!variants || !variants.length) return json({ error: 'This reply has no variants.' }, 400);
    if (activeVariant >= variants.length) return json({ error: 'activeVariant out of range.' }, 400);
    await svc.repo.setTurnVariants(chatId, turnIndex, { variants, activeVariant });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}
