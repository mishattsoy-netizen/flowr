"use client";

import { useStore } from '@/data/store';
import { X } from 'lucide-react';
import { useState } from 'react';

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

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleCreate();
    if (e.key === 'Escape') closeModal();
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-overlay backdrop-blur-sm" onClick={closeModal}>
      <div
        className="relative bg-[var(--sys-color)] border border-[var(--bone-10)] rounded-[var(--radius-big)] p-6 w-[380px] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={closeModal}
          className="absolute top-4 right-4 w-[26px] h-[26px] rounded-full bg-[var(--bone-10)] flex items-center justify-center hover:bg-[var(--bone-15)] transition-colors"
        >
          <X strokeWidth={2} className="w-3 h-3 text-[var(--bone-60)]" />
        </button>

        <h2 className="font-display font-normal text-xl leading-tight text-[var(--bone-100)] pr-8">New Vault</h2>

        <div className="relative group mt-5 mb-5">
          <input
            autoFocus
            type="text"
            placeholder="Vault name"
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full h-10 pl-3.5 pr-9 bg-[var(--app-background)] border border-[var(--bone-15)] rounded-[var(--radius-regular)] text-sm text-[var(--bone-100)] placeholder-[var(--bone-60)] hover:border-[var(--bone-30)] focus:outline-none focus:border-[var(--brand-blue)] transition-colors"
          />
          {name && (
            <button
              onClick={() => setName('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-[var(--bone-10)] text-[var(--bone-60)] hover:text-[var(--bone-100)]"
            >
              <X strokeWidth={2} className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex justify-end gap-2.5">
          <button
            onClick={closeModal}
            className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-[var(--bone-6)] border border-[var(--bone-15)] text-sm font-semibold text-[var(--bone-100)] hover:bg-[var(--bone-12)] transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleCreate}
            disabled={!name.trim()}
            className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-[var(--brand-blue)] text-white text-sm font-semibold transition-all hover:brightness-110 disabled:opacity-50 disabled:pointer-events-none"
            style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 2px 8px rgba(0,0,0,0.25)' }}
          >
            Create
          </button>
        </div>
      </div>
    </div>
  );
}

