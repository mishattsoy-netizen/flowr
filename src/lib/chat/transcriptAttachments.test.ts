import { describe, expect, it } from 'vitest';
import { buildChatHistoryFromTurns, formatTurnMeta, parseChatTurns } from './transcript';
import type { AttachmentMeta } from '@/lib/attachments/types';
import { attachmentManifestBlock } from '@/lib/attachments/manifest';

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


  it('formats manifest lines with caption/size and preserves manifests when compressed', () => {
    const img: AttachmentMeta = {
      id: 'aaaaaaaaaaaaaaaa',
      kind: 'image',
      name: 'scene.png',
      mime: 'image/png',
      size: 2048,
      path: 'assets/chat/aaaaaaaaaaaaaaaa.png',
      width: 1200,
      height: 800,
      caption: 'A sunset over a lake.',
    };
    const block = attachmentManifestBlock([att, img], 1);
    expect(block).toContain('[a1: notes.txt, text, 12 B, 12 chars, id=0123456789abcdef]');
    expect(block).toContain('[a1: scene.png, image, 1200×800, 2.0 KB, "A sunset over a lake.", id=aaaaaaaaaaaaaaaa]'.replace('[a1:', '[a2:'));
    const turns = parseChatTurns(
      `## User

first

<!-- turn: ${formatTurnMeta({ attachments: [img] })} -->

## Flowr

ok

## User

second

## Flowr

ok2
`,
    );
    const hist = buildChatHistoryFromTurns(turns, 30, 'Short summary', 2)
    expect(hist[0].content).toContain('[Summary of the earlier conversation]')
    expect(hist[0].content).toContain('[a1: scene.png, image')
    const limited = buildChatHistoryFromTurns(turns, 2)
    expect(limited[0].content).toContain('scene.png')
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
