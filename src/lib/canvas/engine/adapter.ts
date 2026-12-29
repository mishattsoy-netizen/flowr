import type { CanvasFile, CanvasPage as CanvasFilePage } from '@/lib/vault/canvasFormat';
import type { EditorBlock } from '@/data/store.types';
import { attachBindings, splitBindings, type CanvasDocument, type CanvasPageRecord } from './records';

/**
 * Adapter: vault CanvasFile (format v2) ⇄ engine CanvasDocument.
 * The vault file never stores `canvasId` (that is the entity link) and stores bindings
 * as their own records; the engine keeps bindings embedded in the arrow shape.
 */

export function documentFromCanvasFile(file: Pick<CanvasFile, 'id' | 'background' | 'scene'>): CanvasDocument {
  const pages: CanvasPageRecord[] = file.scene.pages.map((page) => ({
    id: page.id,
    name: page.name,
    shapes: attachBindings(page.shapes as unknown as EditorBlock[], page.bindings).map((s) => ({
      ...s,
      canvasId: file.id,
    })),
  }));
  const activePageId = pages.some((p) => p.id === file.scene.activePageId)
    ? file.scene.activePageId as string
    : pages[0].id;
  return {
    id: file.id,
    background: file.background,
    pages,
    activePageId,
    camera: file.scene.camera,
  };
}

export function pagesFromDocument(doc: CanvasDocument): CanvasFilePage[] {
  return doc.pages.map((page) => {
    const { shapes, bindings } = splitBindings(page.shapes);
    return {
      id: page.id,
      name: page.name,
      shapes: shapes as unknown as Record<string, unknown>[],
      bindings,
    };
  });
}

/** Full v2 file for a document. `meta.title` comes from the vault entity. */
export function canvasFileFromDocument(doc: CanvasDocument, meta: { title: string }): CanvasFile {
  return {
    formatVersion: 3,
    id: doc.id,
    title: meta.title,
    background: doc.background,
    scene: {
      pages: pagesFromDocument(doc),
      activePageId: doc.activePageId,
      camera: doc.camera,
    },
  };
}

/** The scene-only payload the vault PATCH route accepts for content updates. */
export function scenePatchFromDocument(doc: CanvasDocument): Pick<CanvasFile['scene'], 'pages' | 'activePageId' | 'camera'> {
  return {
    pages: pagesFromDocument(doc),
    activePageId: doc.activePageId,
    camera: doc.camera,
  };
}
