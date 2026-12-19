// src/lib/accountDeletion.test.ts
import { describe, it, expect, vi } from 'vitest';
import { wipeDesktopDatabase, type FlowrDesktopDB } from './accountDeletion';

function fakeDb(overrides: Partial<Record<keyof FlowrDesktopDB, any>> = {}): FlowrDesktopDB {
  return {
    getAllEntities: vi.fn().mockResolvedValue([{ id: 'e1' }, { id: 'e2' }]),
    deleteEntity: vi.fn().mockResolvedValue(undefined),
    getAllTasks: vi.fn().mockResolvedValue([{ id: 't1' }]),
    deleteTask: vi.fn().mockResolvedValue(undefined),
    getAllSpaces: vi.fn().mockResolvedValue([{ id: 's1' }]),
    deleteSpace: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('wipeDesktopDatabase', () => {
  it('deletes every entity returned by getAllEntities', async () => {
    const db = fakeDb();
    await wipeDesktopDatabase(db);
    expect(db.deleteEntity).toHaveBeenCalledWith('e1');
    expect(db.deleteEntity).toHaveBeenCalledWith('e2');
    expect(db.deleteEntity).toHaveBeenCalledTimes(2);
  });

  it('deletes every task and every space', async () => {
    const db = fakeDb();
    await wipeDesktopDatabase(db);
    expect(db.deleteTask).toHaveBeenCalledWith('t1');
    expect(db.deleteSpace).toHaveBeenCalledWith('s1');
  });

  it('does nothing and does not throw when everything is already empty', async () => {
    const db = fakeDb({
      getAllEntities: vi.fn().mockResolvedValue([]),
      getAllTasks: vi.fn().mockResolvedValue([]),
      getAllSpaces: vi.fn().mockResolvedValue([]),
    });
    await expect(wipeDesktopDatabase(db)).resolves.toBeUndefined();
    expect(db.deleteEntity).not.toHaveBeenCalled();
  });
});
