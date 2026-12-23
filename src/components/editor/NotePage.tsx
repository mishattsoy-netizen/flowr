"use client";

import { useEffect, useState } from 'react';
import { Entity } from '@/data/store';
import { NoteEditor } from './NoteEditor';
import { SolidNoteEditor } from './solid/SolidNoteEditor';

/**
 * Feature switch for the note editor rewrite:
 * default = solid page; set localStorage `flowr.noteEditor = 'legacy'` (then
 * reopen/reload) to fall back to the old block editor during migration QA.
 */
export function NotePage({ entity, isLoading }: { entity: Entity; isLoading?: boolean }) {
  const [legacy, setLegacy] = useState(false);

  useEffect(() => {
    try {
      setLegacy(window.localStorage.getItem('flowr.noteEditor') === 'legacy');
    } catch {
      setLegacy(false);
    }
  }, []);

  if (legacy) {
    return <NoteEditor key={entity.id} entity={entity} isLoading={isLoading} />;
  }
  return <SolidNoteEditor key={entity.id} entity={entity} isLoading={isLoading} />;
}
