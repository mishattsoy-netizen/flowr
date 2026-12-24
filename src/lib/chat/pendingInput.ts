import { parseChatTurns, type TranscriptTurn } from './transcript';
import { latestQuestionnaire } from './toolCards';

/**
 * Pure "does this chat need the user's input?" check derived from the persisted transcript.
 * Shared by the server chat list (sidebar dots) — keep it free of client/React imports.
 * Cards are only shown on the very last assistant turn, so only that turn can block on input.
 */
interface ParsedTool {
  name: string;
  detail?: string;
}

function parseToolLine(line: string): ParsedTool {
  const trimmed = line.trim();
  if (trimmed.startsWith('{')) {
    try {
      const j = JSON.parse(trimmed) as { name?: unknown; detail?: unknown };
      if (typeof j.name === 'string') {
        return { name: j.name, ...(typeof j.detail === 'string' ? { detail: j.detail } : {}) };
      }
    } catch {
      /* fall through */
    }
  }
  const name = trimmed.split(/\s+/)[0] || '';
  return { name };
}

function deleteRequestId(detail?: string): string | null {
  if (!detail) return null;
  try {
    const j = JSON.parse(detail) as { confirmation?: string; id?: unknown; items?: unknown };
    if (j?.confirmation !== 'delete' || !Array.isArray(j.items) || j.items.length === 0) return null;
    return typeof j.id === 'string' && j.id ? j.id : 'delete-legacy';
  } catch {
    return null;
  }
}

export function turnNeedsInput(turn: TranscriptTurn): boolean {
  if (turn.role !== 'assistant') return false;
  const resolved = new Set((turn.cards ?? []).map((c) => c.id));
  let pendingDelete: string | null = null;
  const tools: ParsedTool[] = [];
  for (const line of turn.tools) {
    const tool = parseToolLine(line);
    tools.push(tool);
    if (!pendingDelete && (tool.name === 'delete_vault_items' || tool.name === 'brain_remove_node' || tool.name === 'delete_skill')) {
      pendingDelete = deleteRequestId(tool.detail);
    }
  }
  if (pendingDelete && !resolved.has(pendingDelete)) return true;
  const questionnaire = latestQuestionnaire(tools);
  if (questionnaire && !resolved.has(questionnaire.id)) return true;
  return false;
}

/** True when the latest turn is an assistant turn with an unresolved question or delete card. */
export function chatNeedsInput(body: string): boolean {
  const turns = parseChatTurns(body);
  const last = turns[turns.length - 1];
  return last ? turnNeedsInput(last) : false;
}

/** True when the latest assistant turn has a persisted, undismissed error card. */
export function chatErrorPending(body: string): boolean {
  const turns = parseChatTurns(body);
  const last = turns[turns.length - 1];
  return !!last && last.role === 'assistant' && !!last.meta?.error && !last.meta.errorDismissed;
}
