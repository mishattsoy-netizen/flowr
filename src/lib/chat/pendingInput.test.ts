import { describe, expect, it } from 'vitest';
import { formatToolCardComment } from './toolCards';
import { chatErrorPending, chatNeedsInput, turnNeedsInput } from './pendingInput';
import { parseChatTurns } from './transcript';

function turnWithTool(name: string, detail: unknown, card?: Parameters<typeof formatToolCardComment>[0]) {
  const line = `<!-- tool: ${JSON.stringify({ name, ok: true, args: {}, detail: JSON.stringify(detail) })} -->`;
  const body = [
    '## User',
    '',
    'do the thing',
    '',
    '## Flowr',
    '',
    'Confirm below.',
    '',
    line,
    ...(card ? [formatToolCardComment(card)] : []),
  ].join('\n');
  const turn = parseChatTurns(body).at(-1)!;
  return { body, turn };
}

describe('chat needs-input detection', () => {
  it('detects an unresolved delete confirmation and clears once its card is recorded', () => {
    const payload = { confirmation: 'delete', id: 'del_1', at: 1, items: [{ kind: 'note', id: 'n1', title: 'Old note' }] };
    const pending = turnWithTool('delete_vault_items', payload);
    expect(turnNeedsInput(pending.turn)).toBe(true);
    expect(chatNeedsInput(pending.body)).toBe(true);

    const resolved = turnWithTool('delete_vault_items', payload, {
      id: 'del_1',
      kind: 'delete',
      status: 'cancelled',
      at: 2,
      items: [{ kind: 'note', title: 'Old note' }],
    });
    expect(turnNeedsInput(resolved.turn)).toBe(false);
    expect(chatNeedsInput(resolved.body)).toBe(false);
  });

  it('detects an unresolved delete_skill confirmation payload the same way', () => {
    const payload = { confirmation: 'delete', id: 'del_9', at: 1, items: [{ kind: 'skill', id: 'x', title: 'x' }] };
    const pending = turnWithTool('delete_skill', payload);
    expect(turnNeedsInput(pending.turn)).toBe(true);
    expect(chatNeedsInput(pending.body)).toBe(true);
  });

  it('detects an unanswered questionnaire and clears after the answer card is saved', () => {
    const payload = {
      kind: 'ask_user',
      id: 'ask_1',
      at: 1,
      questions: [{ id: 'q1', question: 'Which one?', type: 'single', options: [{ label: 'A' }, { label: 'B' }] }],
    };
    const pending = turnWithTool('ask_user', payload);
    expect(chatNeedsInput(pending.body)).toBe(true);

    const answered = turnWithTool('ask_user', payload, {
      id: 'ask_1',
      kind: 'ask_user',
      status: 'answered',
      at: 2,
      answers: [{ question: 'Which one?', answer: 'A' }],
    });
    expect(chatNeedsInput(answered.body)).toBe(false);
  });

  it('does not flag a chat whose latest turn is a user message or an ordinary assistant reply', () => {
    const followed = '## User\n\nhi\n\n## Flowr\n\nConfirm below.\n\n<!-- tool: ' +
      JSON.stringify({ name: 'delete_vault_items', ok: true, args: {}, detail: JSON.stringify({ confirmation: 'delete', id: 'd', items: [{ kind: 'note', id: 'n', title: 'X' }] }) }) +
      ' -->\n\n## User\n\nnever mind';
    expect(chatNeedsInput(followed)).toBe(false);
    expect(chatNeedsInput('## User\n\nhi\n\n## Flowr\n\nAll done.')).toBe(false);
  });

  it('flags an undismissed persisted error and clears it after dismissal', () => {
    const error = { code: 'unknown', title: 'Something went wrong', message: 'boom', actions: [] };
    const pending = `## User\n\nhi\n\n## Flowr\n\n<!-- turn: ${JSON.stringify({ error })} -->`;
    expect(chatErrorPending(pending)).toBe(true);
    const dismissed = `## User\n\nhi\n\n## Flowr\n\n<!-- turn: ${JSON.stringify({ error, errorDismissed: true })} -->`;
    expect(chatErrorPending(dismissed)).toBe(false);
    expect(chatErrorPending('## User\n\nhi\n\n## Flowr\n\nAll good.')).toBe(false);
  });
});
