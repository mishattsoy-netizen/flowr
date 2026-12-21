"use client";

import { useStore } from '@/data/store';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Popup, PopupButton } from '@/components/ui/popup';

/** Deleting a vault needs the name typed out — Flowr popup style. */
export function DeleteSpaceConfirmModal() {
  const { modal, spaces, closeModal, deleteSpace } = useStore();
  const [inputValue, setInputValue] = useState('');

  if (!modal || modal.kind !== 'deleteSpaceConfirm') return null;

  const vault = spaces.find(w => w.id === modal.spaceId);
  if (!vault) return null;

  const isMatch = inputValue === vault.name;

  const handleDelete = () => {
    if (isMatch) {
      deleteSpace(vault.id);
      closeModal();
    }
  };

  return (
    <Popup
      tone="danger"
      icon={<Trash2 className="text-[#CC3925]" strokeWidth={1.75} />}
      title={`Remove workspace "${vault.name}" from Flowr?`}
      description="This removes the workspace from Flowr’s list only. Files in its vault folder (notes, chats, tasks, memories) are not deleted."
      onClose={closeModal}
      width={460}
      actions={
        <>
          <PopupButton variant="secondary" onClick={closeModal}>
            Cancel
          </PopupButton>
          <PopupButton variant="danger" onClick={handleDelete} disabled={!isMatch}>
            Remove workspace
          </PopupButton>
        </>
      }
    >
      <label className="block">
        <span className="mb-2 block text-[13px] text-[var(--bone-60)]">
          Type <span className="font-semibold text-[var(--bone-100)] select-all">{vault.name}</span> to confirm
        </span>
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleDelete();
          }}
          placeholder={vault.name}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          className="h-11 w-full rounded-[12px] border border-[var(--bone-15)] bg-[var(--bone-3)] px-3.5 text-[14px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]"
        />
      </label>
    </Popup>
  );
}
