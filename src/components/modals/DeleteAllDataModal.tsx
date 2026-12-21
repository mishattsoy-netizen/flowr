"use client";

import { Trash2, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '@/data/store';
import { cn } from '@/lib/utils';
import { Popup, PopupButton } from '@/components/ui/popup';

/** Wipe-everything-in-a-vault dialog — Flowr popup style. */
export function DeleteAllDataModal() {
  const { modal, spaces, closeModal, deleteAllSpaceData, activeSpaceId } = useStore();
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>(activeSpaceId || spaces[0]?.id || '');
  const [inputValue, setInputValue] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  if (!modal || modal.kind !== 'deleteAllDataConfirm') return null;

  const selectedSpace = spaces.find(s => s.id === selectedSpaceId);
  const isMatch = inputValue === selectedSpace?.name;

  const handleDelete = async () => {
    if (isMatch && selectedSpaceId) {
      setIsDeleting(true);
      await deleteAllSpaceData(selectedSpaceId);
      // Note: window.location.reload() is called inside deleteAllSpaceData
    }
  };

  return (
    <Popup
      icon={<Trash2 className="text-[#E5484D]" strokeWidth={1.75} />}
      title="Erase all data in this vault?"
      description="Every task, note, canvas, group, chat and shortcut in the selected vault will be permanently deleted, along with the vault itself. This can't be undone."
      onClose={closeModal}
      width={460}
      actions={
        <>
          <PopupButton variant="secondary" onClick={closeModal} disabled={isDeleting}>
            Cancel
          </PopupButton>
          <PopupButton variant="danger" onClick={() => void handleDelete()} disabled={!isMatch || isDeleting}>
            {isDeleting ? 'Deleting…' : 'Delete everything'}
          </PopupButton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="relative">
          <span className="mb-2 block text-[13px] text-[var(--bone-60)]">Vault to wipe</span>
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="flex h-11 w-full items-center justify-between rounded-[12px] border border-[var(--bone-15)] bg-[var(--bone-3)] px-3.5 text-[14px] text-[var(--bone-100)] outline-none transition-colors hover:border-[var(--bone-30)]"
          >
            <span>{selectedSpace?.name || 'Select a vault'}</span>
            <ChevronDown strokeWidth={2} className={cn('h-4 w-4 text-[var(--bone-60)] transition-transform', isOpen && 'rotate-180')} />
          </button>
          {isOpen && (
            <div className="absolute left-0 right-0 top-full z-10 mt-1 overflow-hidden rounded-[12px] border border-[var(--bone-15)] bg-[var(--app-panel)] py-1 shadow-lg">
              {spaces.map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => { setSelectedSpaceId(s.id); setIsOpen(false); setInputValue(''); }}
                  className={cn(
                    'w-full px-3.5 py-2 text-left text-[14px] transition-colors',
                    s.id === selectedSpaceId
                      ? 'bg-[var(--bone-10)] text-[var(--bone-100)]'
                      : 'text-[var(--bone-60)] hover:bg-[var(--bone-5)] hover:text-[var(--bone-100)]',
                  )}
                >
                  {s.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="block">
          <span className="mb-2 block text-[13px] text-[var(--bone-60)]">
            Type <span className="font-semibold text-[var(--bone-100)] select-all">{selectedSpace?.name}</span> to confirm
          </span>
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={selectedSpace?.name}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="h-11 w-full rounded-[12px] border border-[var(--bone-15)] bg-[var(--bone-3)] px-3.5 text-[14px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]"
          />
        </label>
      </div>
    </Popup>
  );
}
