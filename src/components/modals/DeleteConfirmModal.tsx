"use client";

import { useStore } from '@/data/store';
import { Trash2 } from 'lucide-react';
import { Popup, PopupButton } from '@/components/ui/popup';

/** Note / canvas / group / workspace / chat deletion confirmation — Flowr popup style. */
export function DeleteConfirmModal() {
  const { modal, entities, closeModal, deleteEntity, clearSelectedSidebarIds, chatConversations, deleteChatConversation, activeChatId, startTempChat } = useStore();

  if (!modal || modal.kind !== 'deleteConfirm') return null;

  const isMulti = !!modal.entityIds && modal.entityIds.length > 0;

  const entity = modal.entityId && !modal.isChat ? entities.find(e => e.id === modal.entityId) : null;
  const chat = modal.entityId && modal.isChat ? chatConversations.find(c => c.id === modal.entityId) : null;

  if (!isMulti && !entity && !chat) return null;

  const handleDelete = () => {
    if (isMulti) {
      if (modal.isChat) {
        modal.entityIds!.forEach(id => deleteChatConversation(id));
        if (modal.entityIds!.includes(activeChatId ?? '')) {
          startTempChat();
        }
      } else {
        modal.entityIds!.forEach(id => deleteEntity(id));
      }
      clearSelectedSidebarIds();
    } else if (entity) {
      deleteEntity(entity.id);
    } else if (chat) {
      deleteChatConversation(chat.id);
      if (chat.id === activeChatId) {
        startTempChat();
      }
    }
    closeModal();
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
