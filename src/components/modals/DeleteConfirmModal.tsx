"use client";

import { useStore } from '@/data/store';
import { useChatStore } from '@/data/chatStore';
import { vaultClient } from '@/data/vaultClient';
import { hydrateFromVault } from '@/data/vaultSync';
import { isAlreadyGoneDeleteError } from '@/lib/chat/deleteErrors';
import { Trash2 } from 'lucide-react';
import { Popup, PopupButton } from '@/components/ui/popup';

/** Note / canvas / group / workspace / chat deletion confirmation — Flowr popup style. */
export function DeleteConfirmModal() {
  const { modal, entities, closeModal, deleteEntity, clearSelectedSidebarIds, chatConversations, activeChatId, startTempChat } = useStore();

  if (!modal || modal.kind !== 'deleteConfirm') return null;

  const isMulti = !!modal.entityIds && modal.entityIds.length > 0;

  const entity = modal.entityId && !modal.isChat ? entities.find(e => e.id === modal.entityId) : null;
  const chat = modal.entityId && modal.isChat ? chatConversations.find(c => c.id === modal.entityId) : null;

  if (!isMulti && !entity && !chat) return null;

  const deleteFileEntity = async (target: { id: string; type?: string; filePath?: string } | undefined, id: string) => {
    try {
      if (target?.type === 'canvas') await vaultClient.deleteCanvas(target.id)
      else await vaultClient.deleteEntity(target?.filePath || id)
    } catch (err) {
      if (!isAlreadyGoneDeleteError(err)) console.error('Failed to delete vault item:', err)
    }
  }

  const handleDelete = () => {
    const ids = modal.entityIds ?? []
    closeModal()
    if (isMulti) {
      clearSelectedSidebarIds()
      if (modal.isChat) {
        const activeId = useChatStore.getState().activeChatId
        void Promise.all(ids.map((id) => useChatStore.getState().removeChat(id))).then(() => {
          if (activeId && ids.includes(activeId)) startTempChat()
        })
      } else {
        const targets = ids.map((id) => entities.find((e) => e.id === id))
        ids.forEach((id) => deleteEntity(id))
        void Promise.all(targets.map((target, i) => deleteFileEntity(target, ids[i]))).then(() => hydrateFromVault().catch(() => {}))
      }
      return
    }
    if (entity) {
      deleteEntity(entity.id)
      void deleteFileEntity(entity, entity.id).then(() => hydrateFromVault().catch(() => {}))
    } else if (chat) {
      const wasActive = chat.id === useChatStore.getState().activeChatId
      void useChatStore.getState().removeChat(chat.id).then(() => {
        if (wasActive) startTempChat()
      })
    }
  };

  const whatFor = (type: string | undefined): string => {
    switch (type) {
      case 'canvas':
        return 'This canvas';
      case 'folder':
        return 'This group and everything inside it';
      case 'workspace':
        return 'This workspace and everything inside it';
      default:
        return 'This note';
    }
  };

  const title = isMulti
    ? `Delete ${modal.entityIds!.length} ${modal.isChat ? 'chats' : 'items'}?`
    : `Delete "${entity?.title || chat?.title || 'Chat'}"?`;

  const description = isMulti
    ? modal.isChat
      ? `${modal.entityIds!.length} chats and all their messages move to your computer’s Recycle Bin / Trash, where you can restore them.`
      : `${modal.entityIds!.length} items and everything inside them move to your computer’s Recycle Bin / Trash, where you can restore them.`
    : chat
      ? "This chat and all its messages move to your computer’s Recycle Bin / Trash, where you can restore them."
      : `${whatFor(entity?.type)} moves to your computer’s Recycle Bin / Trash, where you can restore it.`;

  return (
    <Popup
      tone="danger"
      icon={<Trash2 className="text-[#CC3925]" strokeWidth={1.75} />}
      title={title}
      description={description}
      onClose={closeModal}
      width={440}
      actions={
        <>
          <PopupButton variant="secondary" onClick={closeModal}>
            Cancel
          </PopupButton>
          <PopupButton variant="danger" onClick={handleDelete}>
            Delete
          </PopupButton>
        </>
      }
    />
  );
}
