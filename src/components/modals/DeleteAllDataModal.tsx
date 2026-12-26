"use client";

import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '@/data/store';
import { Popup, PopupButton } from '@/components/ui/popup';

/** Clear Flowr's local UI cache (localStorage) and reload. Vault files stay on disk. */
export function DeleteAllDataModal() {
  const { modal, closeModal, clearLocalCache, vaultInfo } = useStore();
  const [confirmName, setConfirmName] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  if (!modal || modal.kind !== 'deleteAllDataConfirm') return null;

  const vaultName = vaultInfo?.name || 'Flowr';
  const isMatch = confirmName === vaultName;

  const handleClear = () => {
    if (!isMatch) return;
    setIsDeleting(true);
    clearLocalCache();
  };

  return (
    <Popup
      tone="danger"
      icon={<Trash2 className="text-[#CC3925]" strokeWidth={1.75} />}
      title="Clear local folder cache?"
      description="Clears Flowr’s local UI cache (saved panel layout, tabs and shortcuts) and reloads the app. Files in your vault (notes, chats, tasks, memories) are kept on disk."
      onClose={closeModal}
      width={460}
      actions={
        <>
          <PopupButton variant="secondary" onClick={closeModal} disabled={isDeleting}>
            Cancel
          </PopupButton>
          <PopupButton variant="danger" onClick={handleClear} disabled={!isMatch || isDeleting}>
            {isDeleting ? 'Clearing…' : 'Clear cache'}
          </PopupButton>
        </>
      }
    >
      <label className="block">
        <span className="mb-2 block text-[13px] text-[var(--bone-60)]">
          Type <span className="font-semibold text-[var(--bone-100)] select-all">{vaultName}</span> to confirm
        </span>
        <input
          type="text"
          value={confirmName}
          onChange={(e) => setConfirmName(e.target.value)}
          placeholder={vaultName}
          onKeyDown={(e) => { if (e.key === 'Enter') handleClear(); }}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          className="h-11 w-full rounded-[12px] border border-[var(--bone-15)] bg-[var(--bone-3)] px-3.5 text-[14px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]"
        />
      </label>
    </Popup>
  );
}
