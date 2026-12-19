"use client";

import { useStore } from '@/data/store';
import { FolderPlus } from 'lucide-react';
import { useState } from 'react';
import { Popup, PopupButton } from '@/components/ui/popup';

export function NewSpaceModal() {
  const { modal, closeModal, createSpace, addEntity, setActiveSpaceId, entities } = useStore();
  const [name, setName] = useState('');

  if (!modal || modal.kind !== 'newWorkspace') return null;

  const handleCreate = () => {
    if (!name.trim()) return;

    // 1. Create the Space record in the spaces store
    const id = createSpace({ name: name.trim(), type: 'personal' });

    // 2. Create the corresponding workspace entity in the new space
    const baseName = 'New workspace';
    let wsTitle = baseName;
    let counter = 1;
    while (entities.some(e => e.type === 'workspace' && e.title === wsTitle && e.spaceId === id)) {
      counter++;
      wsTitle = `${baseName} ${counter}`;
    }
    addEntity({
      id,
      title: wsTitle,
      type: 'workspace',
      parentId: null,
      lastModified: Date.now(),
      spaceId: id, // explicitly assign to the new space
    });

    // 3. Set the active space to the new one
    setActiveSpaceId(id);
    setName('');
    closeModal();
  };

  return (
    <Popup
      icon={<FolderPlus strokeWidth={1.75} />}
      title="New Vault"
      description="A separate vault for its own workspaces, groups and notes. You can switch between vaults from the sidebar."
      onClose={closeModal}
      width={440}
      actions={
        <>
          <PopupButton variant="secondary" onClick={closeModal}>
            Cancel
          </PopupButton>
          <PopupButton variant="primary" onClick={handleCreate} disabled={!name.trim()}>
            Create
          </PopupButton>
        </>
      }
    >
      <input
        autoFocus
        type="text"
        placeholder="Vault name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') handleCreate();
        }}
        autoComplete="off"
        spellCheck={false}
        className="h-12 w-full rounded-[14px] border border-[var(--bone-15)] bg-[var(--bone-3)] px-3.5 text-[14px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]"
      />
    </Popup>
  );
}
