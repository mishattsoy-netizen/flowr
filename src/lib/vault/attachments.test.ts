import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AttachmentError,
  TEMP_DIR_REL,
  META_DIR_REL,
  TEXT_DIR_REL,
  cleanupOrphanAttachments,
  cleanupTempAttachments,
  isAllowedAttachmentPath,
  readAttachmentText,
  resolveAttachmentsForSend,
  storeAttachment,
} from './attachments';
import { ATTACHMENT_TEXT_CAP } from '@/lib/attachments/types';

let dir = '';
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-att-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('isAllowedAttachmentPath', () => {
  it('allows note assets under assets/** but blocks traversal, hidden files and non-asset vault folders', () => {
    expect(isAllowedAttachmentPath('assets/showcase-figure.jpg')).toBe(true);
    expect(isAllowedAttachmentPath('assets/media/abc123.png')).toBe(true);
    expect(isAllowedAttachmentPath('assets/sub dir/figure 1.webp')).toBe(true);
    expect(isAllowedAttachmentPath('assets/chat/0123456789abcdef.png')).toBe(true);
    expect(isAllowedAttachmentPath('assets/.env')).toBe(false);
    expect(isAllowedAttachmentPath('assets/../flowr.yaml')).toBe(false);
    expect(isAllowedAttachmentPath('assets/sub/../../secret.png')).toBe(false);
    expect(isAllowedAttachmentPath('notes/showcase.md')).toBe(false);
    expect(isAllowedAttachmentPath('/assets/a.png')).toBe(false);
  });
});

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('attachment store', () => {
  it('stores text content-addressed with dedupe and cached extraction', async () => {
    const a = await storeAttachment(dir, { name: 'hello.txt', bytes: Buffer.from('hello world') });
    const b = await storeAttachment(dir, { name: 'copy.txt', bytes: Buffer.from('hello world') });
    expect(a.kind).toBe('text');
    expect(a.id).toBe(b.id);
    expect(a.path).toMatch(/^assets\/chat\/[a-f0-9]{16}\.txt$/);
    expect(a.chars).toBe(11);
    expect(await readAttachmentText(dir, a)).toBe('hello world');
    const files = await fs.readdir(path.join(dir, 'assets/chat'));
    expect(files).toHaveLength(1);
  });

  it('truncates large extracted text head/tail and caches it', async () => {
    const long = 'A'.repeat(ATTACHMENT_TEXT_CAP * 2);
    const a = await storeAttachment(dir, { name: 'big.md', bytes: Buffer.from(long) });
    expect(a.truncated).toBe(true);
    expect(a.chars).toBe(long.length);
    const cached = await readAttachmentText(dir, a);
    expect(cached.length).toBeLessThan(long.length);
    expect(cached).toContain('truncated: omitted');
  });

  it('reads PNG dimensions and rejects executables or empty files', async () => {
    const img = await storeAttachment(dir, { name: 'pixel.png', bytes: PNG_1X1 });
    expect(img.kind).toBe('image');
    expect(img.mime).toBe('image/png');
    expect(img.width).toBe(1);
    expect(img.height).toBe(1);
    await expect(storeAttachment(dir, { name: 'evil.exe', bytes: Buffer.from('hello') })).rejects.toBeInstanceOf(AttachmentError);
    await expect(storeAttachment(dir, { name: 'evil.txt', bytes: Buffer.from('MZ\x90\x00fake') })).rejects.toThrow(/Executable/);
    await expect(storeAttachment(dir, { name: 'empty.txt', bytes: Buffer.alloc(0) })).rejects.toThrow(/empty/);
  });

  it('stores temp uploads under the cache dir and cleans them together with their meta/text cache', async () => {
    const a = await storeAttachment(dir, { name: 'tmp.txt', bytes: Buffer.from('temp') }, { temp: true });
    expect(a.path.startsWith(`${TEMP_DIR_REL}/`)).toBe(true);
    await fs.access(path.join(dir, META_DIR_REL, `${a.id}.json`));
    await fs.access(path.join(dir, TEXT_DIR_REL, `${a.id}.txt`));
    expect(await cleanupTempAttachments(dir)).toBe(1);
    expect(await fs.readdir(path.join(dir, TEMP_DIR_REL))).toEqual([]);
    await expect(fs.access(path.join(dir, META_DIR_REL, `${a.id}.json`))).rejects.toThrow();
    await expect(fs.access(path.join(dir, TEXT_DIR_REL, `${a.id}.txt`))).rejects.toThrow();
  });

  it('resolves send attachments by id and rejects unknown ids', async () => {
    const a = await storeAttachment(dir, { name: 'note.txt', bytes: Buffer.from('note') });
    const resolved = await resolveAttachmentsForSend(dir, [{ id: a.id }]);
    expect(resolved[0].path).toBe(a.path);
    await expect(resolveAttachmentsForSend(dir, [{ id: 'ffffffffffffffff' }])).rejects.toThrow(/expired/);
  });

  it('cleans orphaned assets but keeps referenced ones', async () => {
    const keep = await storeAttachment(dir, { name: 'keep.txt', bytes: Buffer.from('keep') });
    const drop = await storeAttachment(dir, { name: 'drop.txt', bytes: Buffer.from('drop') });
    await fs.mkdir(path.join(dir, 'chats'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'chats/2026-12-21-test.md'),
      `---\nid: k_test\ntitle: Test\n---\n\n## User\n\nhi\n\n<!-- turn: ${JSON.stringify({ attachments: [keep] })} -->\n`,
      'utf8',
    );
    const removed = await cleanupOrphanAttachments(dir);
    expect(removed).toEqual([drop.path]);
    const left = await fs.readdir(path.join(dir, 'assets/chat'));
    expect(left).toHaveLength(1);
    expect(left[0]).toContain(keep.id);
    // text cache still exists for the kept attachment
    expect(await fs.readFile(path.join(dir, TEXT_DIR_REL, `${keep.id}.txt`), 'utf8')).toBe('keep');
    await expect(fs.access(path.join(dir, META_DIR_REL, `${keep.id}.json`))).resolves.toBeUndefined();
    // the removed asset's meta/text cache entries are deleted together with the asset
    await expect(fs.access(path.join(dir, META_DIR_REL, `${drop.id}.json`))).rejects.toThrow();
    await expect(fs.access(path.join(dir, TEXT_DIR_REL, `${drop.id}.txt`))).rejects.toThrow();
  });

  it('removes cache-only orphans whose asset file is already gone (meta + text)', async () => {
    const keep = await storeAttachment(dir, { name: 'keep2.txt', bytes: Buffer.from('keep2') });
    await fs.mkdir(path.join(dir, 'chats'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'chats/2026-12-21-keep.md'),
      `---\nid: k_keep\ntitle: Keep\n---\n\n<!-- turn: ${JSON.stringify({ attachments: [keep] })} -->\n`,
      'utf8',
    );
    const orphanId = '0123456789abcdef';
    await fs.mkdir(path.join(dir, META_DIR_REL), { recursive: true });
    await fs.mkdir(path.join(dir, TEXT_DIR_REL), { recursive: true });
    await fs.writeFile(path.join(dir, META_DIR_REL, `${orphanId}.json`), '{}', 'utf8');
    await fs.writeFile(path.join(dir, TEXT_DIR_REL, `${orphanId}.txt`), 'orphan text', 'utf8');
    // not a valid attachment id -> must be left untouched
    await fs.writeFile(path.join(dir, META_DIR_REL, 'not-an-id.json'), '{}', 'utf8');
    await cleanupOrphanAttachments(dir);
    await expect(fs.access(path.join(dir, META_DIR_REL, `${orphanId}.json`))).rejects.toThrow();
    await expect(fs.access(path.join(dir, TEXT_DIR_REL, `${orphanId}.txt`))).rejects.toThrow();
    await fs.access(path.join(dir, META_DIR_REL, `${keep.id}.json`));
    await fs.access(path.join(dir, TEXT_DIR_REL, `${keep.id}.txt`));
    await fs.access(path.join(dir, META_DIR_REL, 'not-an-id.json'));
  });
});
