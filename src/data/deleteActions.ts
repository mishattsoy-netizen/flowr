"use client";

import { useStore } from "@/data/store";
import { useChatStore } from "@/data/chatStore";
import { vaultClient } from "@/data/vaultClient";
import { hydrateFromVault } from "@/data/vaultSync";
import { isAlreadyGoneDeleteError } from "@/lib/chat/deleteErrors";
import { confirmDeleteEnabled } from "@/data/runtimeSettings";

/**
 * Shared delete entry points for the UI. With Settings → General → "Confirm before deleting"
 * ON (the default) they open the existing confirmation popups; with it OFF they delete
 * straight away using the same calls the confirmation buttons make.
 */

async function deleteFileEntity(target: { id: string; type?: string; filePath?: string } | undefined, id: string) {
  try {
    if (target?.type === "canvas") await vaultClient.deleteCanvas(target.id);
    else await vaultClient.deleteEntity(target?.filePath || id);
  } catch (err) {
    if (!isAlreadyGoneDeleteError(err)) console.error("Failed to delete vault item:", err);
  }
}

/** Delete sidebar items right now: chats via the chat store, notes/canvases/folders via vaultClient. */
export async function deleteEntitiesNow(ids: string[], isChat = false): Promise<void> {
  if (!ids.length) return;
  const store = useStore.getState();
  if (ids.length > 1) store.clearSelectedSidebarIds();
  if (isChat) {
    const activeId = useChatStore.getState().activeChatId;
    await Promise.all(ids.map((id) => useChatStore.getState().removeChat(id)));
    if (activeId && ids.includes(activeId)) store.startTempChat();
    return;
  }
  const targets = ids.map((id) => store.entities.find((e) => e.id === id));
  ids.forEach((id) => store.deleteEntity(id));
  await Promise.all(targets.map((target, i) => deleteFileEntity(target, ids[i])));
  await hydrateFromVault().catch(() => {});
}

/** Ask (or just do) a note / canvas / folder / workspace-entity / chat delete. */
export function requestDelete(payload: { entityId?: string; entityIds?: string[]; isChat?: boolean }): void {
  if (confirmDeleteEnabled()) {
    useStore.getState().openModal({ kind: "deleteConfirm", ...payload });
    return;
  }
  const ids = payload.entityIds ?? (payload.entityId ? [payload.entityId] : []);
  void deleteEntitiesNow(ids, !!payload.isChat);
}

/** Single chat delete from the sidebar / history panel: returns true when it was deleted immediately. */
export function requestDeleteChat(chatId: string): boolean {
  if (confirmDeleteEnabled()) return false;
  void deleteEntitiesNow([chatId], true);
  return true;
}

/** Remove-workspace delete (the typed-name confirmation): returns true when it was removed immediately. */
export function requestDeleteSpace(spaceId: string): boolean {
  if (confirmDeleteEnabled()) return false;
  useStore.getState().deleteSpace(spaceId);
  return true;
}
