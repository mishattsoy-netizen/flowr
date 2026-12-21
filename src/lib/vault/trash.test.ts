import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo';
import { __setTrashRunnerForTests, resolveTrashTarget, trashVaultPath } from './trash';

describe('OS trash bridge', () => {
  let vaultDir: string;
  let repo: VaultRepo;
  let trashed: string[];

  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-trash-'));
    await initVault(vaultDir);
    repo = createRepo(vaultDir, { debounceMs: 5 });
    trashed = [];
    __setTrashRunnerForTests(async (abs) => {
      trashed.push(abs);
      await fs.rm(abs, { recursive: true, force: true });
    });
  });

  afterEach(async () => {
    __setTrashRunnerForTests(null);
    await repo.close();
    await fs.rm(vaultDir, { recursive: true, force: true });
  });

  it('sends notes, tasks, chats and memories to the OS trash, while renames stay permanent cleanup', async () => {
    const note = await repo.createNote({ title: 'Trash me', blocks: [] });
    const task = await repo.createTask({ title: 'Trash task' });
    const chat = await repo.createChat({ title: 'Trash chat', model: 'fake · test' });
    const memory = await repo.createMemory({ title: 'Trash memory', body: 'Temporary.', group: 'Other' });
    const kept = await repo.createNote({ title: 'Old title', blocks: [] });
    await repo.updateNote(kept.id, { title: 'New title' });

    expect(trashed).toEqual([]);
    await repo.deleteEntity(note.id);
    await repo.deleteTask(task.id);
    await repo.deleteChat(chat.id);
    await repo.deleteMemory(memory.id);

    const rels = trashed.map((abs) => path.relative(vaultDir, abs).split(path.sep).join('/'));
    expect(rels.find((r) => r.startsWith('chats/'))).toMatch(/^chats\/\d{4}-\d{2}-\d{2}-trash-chat\.md$/);
    expect(rels.filter((r) => !r.startsWith('chats/')).sort()).toEqual(['memories/trash-memory.md', 'notes/trash-me.md', 'tasks/trash-task.md']);
    expect(rels).toHaveLength(4);
    await expect(fs.access(path.join(vaultDir, 'memories/trash-memory.md'))).rejects.toThrow();
    await expect(fs.access(path.join(vaultDir, 'notes/new-title.md'))).resolves.toBeUndefined();
  });

  it('sends a deleted notes folder to the OS trash as one tree', async () => {
    await repo.createNote({ title: 'Inside', parentPath: 'notes/Archive', blocks: [] });
    await repo.deleteEntity('notes/Archive');
    expect(trashed).toHaveLength(1);
    expect(trashed[0]).toBe(path.join(vaultDir, 'notes', 'Archive'));
    await expect(fs.access(path.join(vaultDir, 'notes', 'Archive'))).rejects.toThrow();
  });

  it('refuses paths outside the vault and protected internal folders', async () => {
    expect(() => resolveTrashTarget(vaultDir, '../outside.md')).toThrow(/outside the vault/);
    expect(() => resolveTrashTarget(vaultDir, path.join(os.tmpdir(), 'other.md'))).toThrow(/outside the vault/);
    expect(() => resolveTrashTarget(vaultDir, '.flowr/cache/memory/pending.json')).toThrow(/protected/);
    expect(() => resolveTrashTarget(vaultDir, 'notes/.hidden.md')).toThrow(/protected/);
    await expect(trashVaultPath(vaultDir, 'notes/missing.md')).resolves.toBe('missing');
    expect(trashed).toEqual([]);
  });
});
