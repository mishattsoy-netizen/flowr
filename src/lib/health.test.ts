import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo';
import type { VaultService } from '@/lib/vault/service';
import { appendTurnEvent } from '@/lib/agent/turnJournal';
import { getTurnSessionRegistry } from '@/lib/agent/sessions';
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
      close: async () => {
        await repo.close();
      },
    };
  });

  afterEach(async () => {
    await repo.close();
    await fs.rm(vaultDir, { recursive: true, force: true });
  });

  it('reports a dirty journal after a stop/crash, but not while its turn is still running', async () => {
    const chatId = 'k_health_turns';
    appendTurnEvent(vaultDir, chatId, { type: 'start', at: 1, turnId: 't1', prompt: 'old task', mode: 'normal' });
    appendTurnEvent(vaultDir, chatId, { type: 'text', at: 2, delta: 'partial' });
    const reg = getTurnSessionRegistry();
    const session = reg.register({ chatId, turnId: 't1', kind: 'cloud' });
    try {
      let report = await checkVaultHealth(service, { probeProvider: false, readEnv: () => ({}) });
      expect(report.interrupted).toEqual([]);
      expect(report.checks.some((c) => c.id === 'turns')).toBe(false);

      reg.remove(session);
      report = await checkVaultHealth(service, { probeProvider: false, readEnv: () => ({}) });
      expect(report.interrupted.map((t) => t.chatId)).toEqual([chatId]);
      expect(report.checks.find((c) => c.id === 'turns')?.message).toContain('1 interrupted reply');
    } finally {
      reg.remove(session);
    }
  });
});
