import type { VaultRepo } from '@/lib/vault/repo'
import { discardTurnJournal, listRecoveredTurns, type RecoveredTurn } from './turnJournal'

/**
 * Recovered turn journals that can still be acted on: the chat must still exist in the vault and the
 * journal must carry a turn id. Journals left behind for deleted chats, unsaved drafts or corrupt
 * files are pruned here so health strips and sidebar dots never advertise a chat that cannot open.
 */
export async function listPendingRecoveredTurns(
  repo: Pick<VaultRepo, 'getChat'>,
  vaultDir: string,
): Promise<RecoveredTurn[]> {
  const out: RecoveredTurn[] = []
  for (const rec of listRecoveredTurns(vaultDir)) {
    if (!rec.turnId) {
      discardTurnJournal(vaultDir, rec.chatId)
      continue
    }
    let exists = false
    try {
      exists = Boolean(await repo.getChat(rec.chatId))
    } catch {
      exists = false
    }
    if (!exists) {
      discardTurnJournal(vaultDir, rec.chatId)
      continue
    }
    out.push(rec)
  }
  return out
}