import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ToolRegistry } from '../registry';
import { registerBuiltinTools } from './index';
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo';
import { parseChatResult, parseChatResults, parseVaultRefs, toolKind, toolTitle } from '../toolLabels';

let vaultDir: string;
let repo: VaultRepo;
let reg: ToolRegistry;

async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const tool = reg.get(name);
  if (!tool) throw new Error(`tool not registered: ${name}`);
  return tool.execute(args, { vaultDir });
}

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-chats-'));
  await initVault(vaultDir);
  repo = createRepo(vaultDir, { debounceMs: 5 });
  reg = new ToolRegistry();
  registerBuiltinTools(reg, { repo });
});

afterEach(async () => {
  await repo.close();
  await fs.rm(vaultDir, { recursive: true, force: true });
});

async function seedChatAt(title: string, createdIso: string, updatedIso: string, user = 'question', reply = 'answer'): Promise<string> {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const rel = `chats/${createdIso.slice(0, 10)}-${slug}.md`;
  const id = `k_${Math.random().toString(16).slice(2, 10)}`;
  const raw = `---\nid: ${id}\ntitle: ${title}\ncreated: ${createdIso}\nupdated: ${updatedIso}\n---\n\n## User\n\n${user}\n\n## Flowr\n\n${reply}\n`;
  await fs.writeFile(path.join(vaultDir, rel), raw, 'utf8');
  repo.rebuildIndex();
  return rel;
}

async function seedChat(title: string, user: string, reply: string): Promise<string> {
  const chat = await repo.createChat({ title });
  await repo.appendTurn(chat.id, { role: 'user', content: user });
  await repo.appendTurn(chat.id, { role: 'assistant', content: reply });
  return chat.path;
}

describe('chat tools (list_chats / search_chats / read_chat)', () => {
  it('list_chats returns pill lines that parse into chat vault refs', async () => {
    await seedChat('Trading plan', 'make me a trading plan', 'Here is your plan for Q1.');
    await seedChat('Pskov weather', 'weather in pskov', 'It is -4°C and snowing.');

    const out = await call('list_chats');
    const refs = parseVaultRefs(out);
    expect(refs).toHaveLength(2);
    expect(refs.every((r) => r.kind === 'chat')).toBe(true);
    expect(refs.map((r) => r.title).sort()).toEqual(['Pskov weather', 'Trading plan']);
    expect(refs[0].path).toMatch(/^chats\/.+\.md$/);
  });

  it('search_chats finds conversations by words and returns pills with an excerpt', async () => {
    await seedChat('Trading plan', 'make me a trading plan', 'Here is your plan for Q1.');
    await seedChat('Pskov weather', 'weather in pskov', 'It is -4°C and snowing.');

    const out = await call('search_chats', { query: 'snowing' });
    const refs = parseVaultRefs(out);
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ kind: 'chat', title: 'Pskov weather' });
    expect(refs[0].snippet ?? '').toContain('snowing');

    const none = await call('search_chats', { query: 'zzz-nothing' });
    expect(none).toContain('No past conversations matched');
  });

  it('read_chat returns the transcript and a pill header; unknown path is an error', async () => {
    const chatPath = await seedChat('Trading plan', 'make me a trading plan', 'Here is your plan for Q1.');

    const out = await call('read_chat', { path: chatPath });
    expect(out).toContain('Chat "Trading plan" (chats/');
    expect(out).toContain('User:\nmake me a trading plan');
    expect(out).toContain('Flowr:\nHere is your plan for Q1.');
    expect(parseChatResult(out)).toMatchObject({ kind: 'chat', title: 'Trading plan', path: chatPath });

    // limit keeps only the newest messages
    const lastOnly = await call('read_chat', { path: chatPath, limit: 1 });
    expect(lastOnly).toContain('Flowr:\nHere is your plan for Q1.');
    expect(lastOnly).not.toContain('User:\nmake me a trading plan');

    const missing = await call('read_chat', { path: 'chats/nope.md' });
    expect(missing).toContain('Chat not found');
  });

  it('filters by one exact date, by a date period, and respects limit', async () => {
    await seedChatAt('Monday chat', '2026-12-14T09:00:00.000Z', '2026-12-14T09:05:00.000Z', 'monday question');
    await seedChatAt('Wednesday chat', '2026-12-16T10:00:00.000Z', '2026-12-16T10:05:00.000Z', 'wednesday question');
    await seedChatAt('Friday chat', '2026-12-18T11:00:00.000Z', '2026-12-18T11:05:00.000Z', 'friday question');

    const oneDay = parseVaultRefs(await call('list_chats', { date: '2026-12-16' }));
    expect(oneDay.map((r) => r.title)).toEqual(['Wednesday chat']);

    const period = parseVaultRefs(await call('list_chats', { from: '2026-12-15', to: '2026-12-18' }));
    expect(period.map((r) => r.title)).toEqual(['Friday chat', 'Wednesday chat']);

    const capped = parseVaultRefs(await call('list_chats', { from: '2026-12-15', to: '2026-12-18', limit: 1 }));
    expect(capped.map((r) => r.title)).toEqual(['Friday chat']);

    const none = await call('list_chats', { date: '2026-12-25' });
    expect(none).toContain('No conversations saved in this vault on 2026-12-25');

    expect(await call('list_chats', { date: '16-12-2026' })).toContain('is not a date');
    expect(await call('list_chats', { date: '2026-02-31' })).toContain('not a real calendar date');
    expect(await call('list_chats', { from: '2026-12-18', to: '2026-12-15' })).toContain('is after');
    expect(await call('list_chats', { date: '2026-12-15', from: '2026-12-15' })).toContain('not both');
  })

  it('search_chats can be narrowed to a date period and takes a result limit', async () => {
    await seedChatAt('Monday trading', '2026-12-14T09:00:00.000Z', '2026-12-14T09:05:00.000Z', 'trading plan monday');
    await seedChatAt('Friday trading', '2026-12-18T11:00:00.000Z', '2026-12-18T11:05:00.000Z', 'trading plan friday');
    await seedChatAt('Friday weather', '2026-12-18T12:00:00.000Z', '2026-12-18T12:05:00.000Z', 'weather report');

    const inPeriod = parseVaultRefs(await call('search_chats', { query: 'trading', from: '2026-12-16', to: '2026-12-18' }));
    expect(inPeriod.map((r) => r.title)).toEqual(['Friday trading']);

    const oneDay = parseVaultRefs(await call('search_chats', { query: 'friday', date: '2026-12-18' }));
    expect(oneDay.map((r) => r.title).sort()).toEqual(['Friday trading', 'Friday weather']);

    const limited = parseVaultRefs(await call('search_chats', { query: 'trading', limit: 1 }));
    expect(limited).toHaveLength(1);
    expect(limited[0].title).toBe('Friday trading');
  })

  it('read_chat can read several chats at once and honours the message limit', async () => {
    const a = await seedChat('First chat', 'first question', 'first answer');
    const b = await seedChat('Second chat', 'second question', 'second answer');
    const out = await call('read_chat', { paths: [a, b], limit: 1 });
    expect(out).toContain('Chat "First chat"');
    expect(out).toContain('first answer');
    expect(out).toContain('Chat "Second chat"');
    expect(out).toContain('second answer');
    expect(out).not.toContain('first question');
    expect(parseChatResults(out).map((r) => ({ title: r.title, path: r.path }))).toEqual([
      { title: 'First chat', path: a },
      { title: 'Second chat', path: b },
    ]);

    // batch is capped at 10 chats per call, the rest is reported
    const many: string[] = [];
    for (let i = 0; i < 11; i++) many.push(await seedChat(`Batch chat ${i}`, `q${i}`, `a${i}`));
    const capped = await call('read_chat', { paths: many });
    expect(parseChatResults(capped)).toHaveLength(10);
    expect(capped).toContain('Only the first 10 chats were read');
  })

  it('labels and kinds cover the chat tools', () => {
    expect(toolKind('list_chats')).toBe('chat');
    expect(toolKind('read_chat')).toBe('chat');
    expect(toolTitle('list_chats')).toBe('Listed past chats');
    expect(toolTitle('search_chats')).toBe('Searched past chats');
    expect(toolTitle('read_chat')).toBe('Read a past chat');
  });
});
