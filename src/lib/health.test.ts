import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo';
import type { VaultService } from '@/lib/vault/service';
import { appendTurnEvent, discardTurnJournal } from '@/lib/agent/turnJournal';
import { checkVaultHealth } from './health';

describe('health interrupted turns', () => {
  let vaultDir: string;
  let repo: VaultRepo;
  let service: VaultService;

  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-health-'));
    await initVault(vaultDir);
    repo = createRepo(vaultDir, { debounceMs: 5 });
    service = {
      vaultDir,
      repo,
      subscribe: () => () => {},
      emit: () => {},
      close: async () => {
        await repo.close();
      },
    };
  });

  afterEach(async () => {
    await repo.close();
    await fs.rm(vaultDir, { recursive: true, force: true });
  });

  it('reports every dirty journal as an interrupted turn', async () => {
    const chatId = 'k_health_turns';
    appendTurnEvent(vaultDir, chatId, { type: 'start', at: 1, turnId: 't1', prompt: 'old task', mode: 'normal' });
    appendTurnEvent(vaultDir, chatId, { type: 'text', at: 2, delta: 'partial' });
    const report = await checkVaultHealth(service, { probeProvider: false, readEnv: () => ({}) });
    expect(report.interrupted.map((t) => t.chatId)).toEqual([chatId]);
    expect(report.checks.find((c) => c.id === 'turns')?.message).toContain('1 interrupted reply');

    discardTurnJournal(vaultDir, chatId);
    const after = await checkVaultHealth(service, { probeProvider: false, readEnv: () => ({}) });
    expect(after.interrupted).toEqual([]);
    expect(after.checks.some((c) => c.id === 'turns')).toBe(false);
  });
});
