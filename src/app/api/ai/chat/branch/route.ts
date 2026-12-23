import { getVault } from '@/lib/vault/service';
import { formatTurnMeta, parseChatTurns } from '@/lib/chat/transcript';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/**
 * POST /api/ai/chat/branch — create a branch chat (Slice 5k.7).
 * Body: { chatId, turnIndex, replacementText? }.
 *  - turnIndex points at a USER turn: copy turns before it, append the (edited) prompt, title = edited text when it is the first turn.
 *  - turnIndex points at an ASSISTANT turn (retry an older reply): copy turns before its user prompt, re-append that prompt.
 * The original chat is never modified. The client opens the new chat and auto-sends its last user prompt.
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
  const replacementText = typeof body.replacementText === 'string' ? body.replacementText.trim() : undefined;
  if (!chatId) return json({ error: 'chatId is required.' }, 400);
  if (turnIndex < 0) return json({ error: 'turnIndex is required.' }, 400);
  try {
    const svc = await getVault();
    if (!svc) return json({ error: 'No vault is open.' }, 400);
    const repo = svc.repo;
    const chat = await repo.getChat(chatId);
    if (!chat) return json({ error: 'Chat not found.' }, 404);
    const turns = parseChatTurns(chat.body);
    const target = turns[turnIndex];
    if (!target) return json({ error: 'Turn not found.' }, 400);

    let cut: number;
    let prompt: string;
    let promptMeta: (typeof turns)[number]['meta'];
    if (target.role === 'user') {
      cut = turnIndex;
      prompt = replacementText || target.content;
      promptMeta = target.meta;
    } else {
      // Retry-branch of an older reply: replay its user prompt from scratch.
      let userIdx = -1;
      for (let i = turnIndex - 1; i >= 0; i--) {
        if (turns[i].role === 'user') {
          userIdx = i;
          break;
        }
      }
      if (userIdx < 0) return json({ error: 'No user message before that reply.' }, 400);
      cut = userIdx;
      prompt = turns[userIdx].content;
      promptMeta = turns[userIdx].meta;
    }
    if (!prompt.trim()) return json({ error: 'The prompt is empty.' }, 400);

    const title =
      cut === 0 && replacementText
        ? prompt.replace(/\s+/g, ' ').slice(0, 60)
        : chat.title;
    const created = await repo.createChat({
      title,
      model: chat.model,
      provider: chat.model_provider,
      modelId: chat.model_id,
      branchedFrom: { chatId: chat.id, title: chat.title, turnIndex },
    });

    // Copy the history before the branch point verbatim (turns, tool logs, turn meta, cards).
    for (let i = 0; i < cut; i++) {
      const t = turns[i];
      await repo.appendTurn(created.id, {
        role: t.role,
        content: t.content,
        ...(t.tools.length ? { toolLog: t.tools.join('\n') } : {}),
        ...(t.meta ? { meta: formatTurnMeta(t.meta) } : {}),
      });
      if (t.cards?.length) {
        for (const card of t.cards) await repo.appendChatCard(created.id, card);
      }
    }
    // The (edited) user prompt becomes the branch's latest user turn; the client sends it next (mode: retry).
    await repo.appendTurn(created.id, {
      role: 'user',
      content: prompt,
      meta: formatTurnMeta({
        at: Date.now(),
        ...(promptMeta?.attachments?.length ? { attachments: promptMeta.attachments } : {}),
      }),
    });

    return json({ chatId: created.id, title: created.title, prompt });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}
