import { describe, expect, it } from 'vitest';
import { buildChatHistoryFromTurns, formatTurnMeta, parseChatTurns } from './transcript';
import type { AttachmentMeta } from '@/lib/attachments/types';

const att: AttachmentMeta = {
  id: '0123456789abcdef',
  kind: 'text',
  name: 'notes.txt',
  mime: 'text/plain',
  size: 12,
  path: 'assets/chat/0123456789abcdef.txt',
  textPath: '.flowr/cache/attachments/text/0123456789abcdef.txt',
  chars: 12,
};

describe('transcript attachments', () => {
  it('persists user attachments in turn meta and rebuilds them', () => {
    const body = `## User\n\nsee attached\n\n<!-- turn: ${formatTurnMeta({ attachments: [att] })} -->\n\n## Flowr\n\nGot it.\n`;
    const turns = parseChatTurns(body);
    expect(turns).toHaveLength(2);
    expect(turns[0].meta?.attachments?.[0]).toMatchObject({ id: att.id, name: 'notes.txt', kind: 'text' });
    expect(turns[1].role).toBe('assistant');
  });

  it('keeps attachment-only user turns and adds a lightweight history note', () => {
    const body = `## User\n\n\n\n<!-- turn: ${formatTurnMeta({ attachments: [att] })} -->\n\n## Flowr\n\nDone.\n`;
    const turns = parseChatTurns(body);
    expect(turns[0].content).toBe('');
    const hist = buildChatHistoryFromTurns(turns);
    // Attachment metadata is preserved on history messages; the server rehydrates real contents.
    expect(hist[0].historyAttachments?.[0]?.name).toBe('notes.txt');
    expect(hist[0].content).not.toContain('extracted text body');
  });
});
