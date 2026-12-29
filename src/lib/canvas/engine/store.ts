import { createStore, type StoreApi } from 'zustand/vanilla';
import type { EditorBlock } from '@/data/store.types';
import { generateId } from '@/data/store.helpers';
import { generateGroupId } from '@/lib/groupUtils';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { nextZIndex, byZIndexAscending } from '@/lib/canvas/zOrder';
import { CanvasHistory, diffSnapshots, type ShapeMap } from './history';
import {
  DEFAULT_CAMERA,
  createPageRecord,
  type CanvasBackground,
  type CanvasCamera,
  type CanvasDocument,
  type CanvasPageRecord,
} from './records';

/**
 * Canvas engine store (whiteboard S1) — one store per open canvas document.
 *
 * Replaces the old global zustand canvas-block slice: shapes live here (per page),
 * every mutation bumps `revision` so the vault sync can flush the document, and
 * undo/redo runs on shape-level history marks (see ./history.ts).
 *
 * `blocks` is the active page's shape array (same reference as `pages[i].shapes`),
 * each shape stamped with `canvasId` so the canvas components keep working unchanged.
 */

export interface CanvasEngineState {
  id: string;
  hydrated: boolean;
  background: CanvasBackground;
  pages: CanvasPageRecord[];
  activePageId: string;
  /** Active page shapes, canvasId stamped — what the canvas UI renders. */
  blocks: EditorBlock[];
  camera: CanvasCamera;
  /** Bumps on every document mutation (blocks, pages, background, camera). */
  revision: number;
  /** Revision last confirmed written to the vault file — `revision === savedRevision` = saved. */
  savedRevision: number;
  canUndo: boolean;
  canRedo: boolean;
  /** Label of the history entry undo() / redo() would act on (S1) — e.g. "Move", "Add shapes". */
  undoLabel: string | null;
  redoLabel: string | null;

  // document lifecycle
  hydrate(doc: CanvasDocument): void;
  toDocument(): CanvasDocument;
  /** Called by vault sync after the file write succeeded. */
  setSavedRevision(revision: number): void;
  setBackground(patch: CanvasBackground): void;
  setCamera(patch: Partial<CanvasCamera>): void;

  // shape actions (same names/semantics as the old global canvas slice)
  addCanvasBlock(block: EditorBlock): void;
  updateCanvasBlock(id: string, updates: Partial<EditorBlock>): void;
  updateCanvasBlocks(batch: { id: string; updates: Partial<EditorBlock> }[]): void;
  deleteCanvasBlock(id: string): void;
  replaceCanvasBlocks(canvasId: string, blocks: EditorBlock[]): void;
  /** Re-key the engine when its entity id changes (temp id → vault `c_…` id) — CRITICAL: stamps the
   *  closed-over `canvasId` so blocks added afterwards are not dropped by `b.canvasId === entity.id` filters. */
  rekey(newId: string): void;
  moveCanvasFrame(frameId: string, deltaX: number, deltaY: number): void;
  groupBlocks(ids: string[]): string;
  ungroupBlocks(groupId: string): void;
  duplicateBlocks(ids: string[], offset?: { dx: number; dy: number }): string[];
  /** S6 paste: clone external snapshots into this canvas (fresh ids, remapped bindings/groups), returning the new top-level ids. */
  pasteBlocks(snapshots: EditorBlock[], offset?: { dx: number; dy: number }): string[];

  // pages
  setActivePage(pageId: string): void;
  addPage(name?: string): string;
  renamePage(pageId: string, name: string): void;
  removePage(pageId: string): boolean;
  duplicatePage(pageId: string, name?: string): string | null;

  // history
  mark(opts?: { label?: string; key?: string; windowMs?: number }): void;
  undo(): boolean;
  redo(): boolean;
  clearHistory(): void;
  /** Run a batch of mutations as ONE history mark. */
  run<T>(label: string, fn: () => T): T;
}

export type CanvasEngineStore = StoreApi<CanvasEngineState>;

const stamp = (canvasId: string, shapes: EditorBlock[]): EditorBlock[] =>
  shapes.map((s) => (s.canvasId === canvasId ? s : { ...s, canvasId }));

function snapshotPages(pages: CanvasPageRecord[]): Map<string, EditorBlock> {
  const map = new Map<string, EditorBlock>();
  for (const page of pages) for (const shape of page.shapes) map.set(shape.id, shape);
  return map;
}

function normalizeForCompare(list: EditorBlock[]): string {
  return JSON.stringify(
    [...list]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((b) => ({ ...b, canvasId: undefined })),
  );
}

/** Remap ids of a set of shapes into fresh clones (shared by duplicateBlocks / duplicatePage). */
function cloneShapes(
  src: EditorBlock[],
  canvasId: string,
  offset: { dx: number; dy: number } = { dx: 0, dy: 0 },
): { clones: EditorBlock[]; idMap: Map<string, string> } {
  const idMap = new Map<string, string>(src.map((b) => [b.id, generateId()]));
  const groupIdMap = new Map<string, string>();
  src.forEach((b) => {
    if (b.groupId && !groupIdMap.has(b.groupId)) groupIdMap.set(b.groupId, generateGroupId());
  });
  const remapBinding = (bd?: EditorBlock['startBinding']) =>
    bd && idMap.has(bd.blockId) ? { ...bd, blockId: idMap.get(bd.blockId)! } : undefined;
  const clones = src.map((b) => ({
    ...b,
    id: idMap.get(b.id)!,
    canvasId,
    x: (b.x ?? 0) + offset.dx,
    y: (b.y ?? 0) + offset.dy,
    points: b.points ? b.points.map(([px, py]) => [px + offset.dx, py + offset.dy] as [number, number]) : b.points,
    containerId: b.containerId ? (idMap.get(b.containerId) ?? b.containerId) : undefined,
    groupId: b.groupId ? groupIdMap.get(b.groupId) : undefined,
    parentId: b.parentId && idMap.has(b.parentId) ? idMap.get(b.parentId) : b.parentId,
    startBinding: remapBinding(b.startBinding),
    endBinding: remapBinding(b.endBinding),
  }));
  return { clones, idMap };
}

export function createCanvasEngine(initial?: Partial<CanvasDocument> & { id: string }): CanvasEngineStore {
  let canvasId = initial?.id ?? 'unknown';
  const history = new CanvasHistory();
  let baseline: Map<string, EditorBlock> = new Map();

  const store = createStore<CanvasEngineState>((set, get) => {
    /** Replace the active page's shapes, keeping `pages` and `blocks` in sync. */
    const withBlocks = (state: CanvasEngineState, nextBlocks: EditorBlock[]): Partial<CanvasEngineState> => ({
      blocks: nextBlocks,
      pages: state.pages.map((p) => (p.id === state.activePageId ? { ...p, shapes: nextBlocks } : p)),
      revision: state.revision + 1,
    });

    const historyFlags = () => ({
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      undoLabel: history.peekUndo()?.label ?? null,
      redoLabel: history.peekRedo()?.label ?? null,
    });

    /** Push a page-structure op (S7: add/rename/remove/duplicate) so undo/redo restores pages. */
    const pushPageOp = (
      label: string,
      before: { pages: CanvasPageRecord[]; active: string },
      after: { pages: CanvasPageRecord[]; active: string },
    ) => {
      history.push({
        pageId: after.active,
        label,
        before: {},
        after: {},
        pagesBefore: before.pages,
        pagesAfter: after.pages,
        activeBefore: before.active,
        activeAfter: after.active,
      });
      set(historyFlags());
    };

    /** Re-state pages + active page from a page-op history snapshot. */
    const restorePages = (state: CanvasEngineState, pages: CanvasPageRecord[], active: string): Partial<CanvasEngineState> => {
      const activePageId = pages.some((p) => p.id === active) ? active : pages[0].id;
      return {
        pages,
        activePageId,
        blocks: pages.find((p) => p.id === activePageId)?.shapes ?? [],
        revision: state.revision + 1,
      };
    };

    const applyShapeMap = (state: CanvasEngineState, map: ShapeMap, pageId: string): Partial<CanvasEngineState> => {
      const ids = Object.keys(map);
      const remaining = new Set(ids);
      const pages = state.pages.map((page) => {
        let changed = false;
        const next: EditorBlock[] = [];
        for (const shape of page.shapes) {
          if (!(shape.id in map)) {
            next.push(shape);
            continue;
          }
          changed = true;
          remaining.delete(shape.id);
          const value = map[shape.id];
          if (value) next.push({ ...value, canvasId });
        }
        return changed ? { ...page, shapes: next } : page;
      });
      // Shapes that were deleted by the action and are being re-added by undo.
      const additions = ids.filter((id) => map[id] !== null && remaining.has(id));
      if (additions.length > 0) {
        const idx = Math.max(0, pages.findIndex((p) => p.id === pageId));
        const page = pages[idx];
        pages[idx] = {
          ...page,
          shapes: [...page.shapes, ...additions.map((id) => ({ ...(map[id] as EditorBlock), canvasId }))],
        };
      }
      return {
        pages,
        blocks: pages.find((p) => p.id === state.activePageId)?.shapes ?? [],
        revision: state.revision + 1,
      };
    };

    const initialDoc = createDocumentSafe(initial);
    const initPages = stampPages(initialDoc.pages, canvasId);
    baseline = snapshotPages(initPages);

    return {
      id: canvasId,
      hydrated: false,
      background: initialDoc.background,
      pages: initPages,
      activePageId: initPages.some((p) => p.id === initialDoc.activePageId) ? initialDoc.activePageId : initPages[0].id,
      blocks: initPages.find((p) => p.id === initialDoc.activePageId)?.shapes ?? initPages[0].shapes,
      camera: initialDoc.camera ?? { ...DEFAULT_CAMERA },
      revision: 0,
      savedRevision: 0,
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      redoLabel: null,

      // ── document lifecycle ────────────────────────────────────────────

      hydrate(doc) {
        const pages = stampPages(doc.pages.length > 0 ? doc.pages : [createPageRecord()], canvasId);
        const activePageId = pages.some((p) => p.id === doc.activePageId) ? doc.activePageId : pages[0].id;
        const next: CanvasDocument = {
          id: canvasId,
          background: doc.background ?? {},
          pages,
          activePageId,
          camera: doc.camera ?? { ...DEFAULT_CAMERA },
        };
        const current = get();
        if (current.hydrated && JSON.stringify(documentOf(current)) === JSON.stringify(next)) return;
        history.clear();
        baseline = snapshotPages(pages);
        const nextRevision = current.revision + 1;
        set({
          hydrated: true,
          background: next.background,
          pages,
          activePageId,
          blocks: pages.find((p) => p.id === activePageId)?.shapes ?? pages[0].shapes,
          camera: next.camera,
          revision: nextRevision,
          savedRevision: nextRevision,
          canUndo: false,
          canRedo: false,
          undoLabel: null,
          redoLabel: null,
        });
      },

      setSavedRevision(rev) {
        set((s) => ({ savedRevision: Math.max(s.savedRevision, rev) }));
      },

      toDocument() {
        const s = get();
        return {
          id: s.id,
          background: s.background,
          pages: s.pages,
          activePageId: s.activePageId,
          camera: s.camera,
        };
      },

      setBackground(patch) {
        set((s) => ({ background: { ...s.background, ...patch }, revision: s.revision + 1 }));
      },

      setCamera(patch) {
        set((s) => ({ camera: { ...s.camera, ...patch }, revision: s.revision + 1 }));
      },

      // ── shape actions ─────────────────────────────────────────────────

      addCanvasBlock(block) {
        const s = get();
        const withZ = block.zIndex != null ? block : { ...block, zIndex: nextZIndex(s.blocks) };
        set(withBlocks(s, [...s.blocks, { ...withZ, canvasId }]));
      },

      updateCanvasBlock(id, updates) {
        const s = get();
        if (!s.blocks.some((b) => b.id === id)) return;
        set(withBlocks(s, s.blocks.map((b) => (b.id === id ? { ...b, ...updates } : b))));
      },

      updateCanvasBlocks(batch) {
        const s = get();
        const map = new Map(batch.map((u) => [u.id, u.updates]));
        set(withBlocks(s, s.blocks.map((b) => {
          const up = map.get(b.id);
          return up ? { ...b, ...up } : b;
        })));
      },

      deleteCanvasBlock(id) {
        const s = get();
        const all = s.blocks;
        const dependents = all.filter((b) => b.startBinding?.blockId === id || b.endBinding?.blockId === id);
        const rewritten = new Map<string, Partial<EditorBlock>>();
        for (const dep of dependents) {
          const resolved = resolvePoints(dep, all);
          const upd: Partial<EditorBlock> = {};
          if (dep.startBinding?.blockId === id) {
            upd.startBinding = undefined;
            if (resolved.length > 0) upd.points = [resolved[0], ...(dep.points ?? [])];
          }
          if (dep.endBinding?.blockId === id) {
            upd.endBinding = undefined;
            const base = upd.points ?? dep.points ?? [];
            if (resolved.length > 1) upd.points = [...base, resolved[resolved.length - 1]];
          }
          rewritten.set(dep.id, upd);
        }
        // Deleting a container (shape/arrow) also deletes its bound label, if any.
        const boundLabel = all.find((b) => b.type === 'text' && b.containerId === id);
        if (!all.some((b) => b.id === id) && !boundLabel) return;
        set(withBlocks(
          s,
          all
            .filter((b) => b.id !== id && b.id !== boundLabel?.id)
            .map((b) => (rewritten.has(b.id) ? { ...b, ...rewritten.get(b.id) } : b)),
        ));
      },

      rekey(newId) {
        if (!newId || newId === canvasId) return;
        canvasId = newId;
        const s = get();
        const pages = stampPages(s.pages, canvasId);
        set({
          id: canvasId,
          pages,
          blocks: pages.find((p) => p.id === s.activePageId)?.shapes ?? pages[0]?.shapes ?? [],
          revision: s.revision + 1,
        });
      },

      replaceCanvasBlocks(targetCanvasId, blocks) {
        if (targetCanvasId !== canvasId) return;
        const s = get();
        const incoming = stamp(canvasId, blocks);
        // External edits that merely echo back the current state must not loop into a new write.
        if (normalizeForCompare(s.blocks) === normalizeForCompare(incoming)) return;
        history.clear();
        set({
          ...withBlocks(s, incoming),
          canUndo: false,
          canRedo: false,
          undoLabel: null,
          redoLabel: null,
        });
        baseline = snapshotPages(get().pages);
      },

      moveCanvasFrame(frameId, deltaX, deltaY) {
        const s = get();
        set(withBlocks(s, s.blocks.map((b) => {
          if (b.id === frameId) return { ...b, x: (b.x || 0) + deltaX, y: (b.y || 0) + deltaY };
          if (b.parentId === frameId) return { ...b, x: (b.x || 0) + deltaX, y: (b.y || 0) + deltaY };
          return b;
        })));
      },

      groupBlocks(ids) {
        const groupId = generateGroupId();
        const s = get();
        const idSet = new Set(ids);
        set(withBlocks(s, s.blocks.map((b) => (idSet.has(b.id) ? { ...b, groupId } : b))));
        return groupId;
      },

      ungroupBlocks(groupId) {
        const s = get();
        set(withBlocks(s, s.blocks.map((b) => {
          if (b.groupId !== groupId) return b;
          const { groupId: _g, ...rest } = b;
          return rest as EditorBlock;
        })));
      },

      duplicateBlocks(ids, offset) {
        const s = get();
        const dx = offset?.dx ?? 0;
        const dy = offset?.dy ?? 0;
        const idSet = new Set(ids);

        // Source set = requested blocks + each one's bound label (labels aren't independently
        // selectable, so they wouldn't otherwise be included).
        const src: EditorBlock[] = [];
        const seen = new Set<string>();
        ids.forEach((id) => {
          const b = s.blocks.find((x) => x.id === id);
          if (!b || seen.has(b.id)) return;
          seen.add(b.id); src.push(b);
          // Ctrl+D on one member of a group duplicates the WHOLE group (a lone copy wrapped in
          // its own 1-item group was the bug); cloneShapes remaps groupId for the copied set.
          if (b.groupId) {
            s.blocks.forEach((m) => {
              if (m.groupId === b.groupId && m.canvasId === b.canvasId && !seen.has(m.id)) { seen.add(m.id); src.push(m); }
            });
          }
        });
        const requestedCount = ids.length; // return ids only for the explicitly requested blocks
        // Bound labels of every copied shape ride along (labels aren't independently selectable).
        s.blocks.forEach((b) => {
          if (b.type === 'text' && b.containerId && seen.has(b.containerId) && !seen.has(b.id)) {
            seen.add(b.id);
            src.push(b);
          }
        });
        if (src.length === 0) return [];

        const { clones, idMap } = cloneShapes(src, canvasId, { dx, dy });

        // Clones land on top with distinct ascending z, following the sources' z-order.
        let nextZ = nextZIndex(s.blocks);
        const zBySourceId = new Map<string, number>();
        [...src.slice(0, requestedCount).sort(byZIndexAscending), ...src.slice(requestedCount)].forEach((b) => {
          zBySourceId.set(b.id, nextZ);
          nextZ += 1;
        });
        const zClones = clones.map((c, i) => ({ ...c, zIndex: zBySourceId.get(src[i].id)! }));

        set(withBlocks(s, [...s.blocks, ...zClones]));
        return ids.map((id) => idMap.get(id)).filter((x): x is string => !!x);
      },

      pasteBlocks(snapshots, offset) {
        if (snapshots.length === 0) return [];
        const s = get();
        const dx = offset?.dx ?? 0;
        const dy = offset?.dy ?? 0;
        // cloneShapes gives every block a fresh id, remaps containerId / groupId / parentId
        // and internal start/end bindings to the copied set (bindings pointing outside are dropped).
        const { clones } = cloneShapes(snapshots, canvasId, { dx, dy });
        let nextZ = nextZIndex(s.blocks);
        const zClones = clones.map((c) => ({ ...c, zIndex: nextZ++ }));
        set(withBlocks(s, [...s.blocks, ...zClones]));
        return zClones.map((c) => c.id);
      },

      // ── pages ─────────────────────────────────────────────────────────

      setActivePage(pageId) {
        const s = get();
        if (pageId === s.activePageId) return;
        const page = s.pages.find((p) => p.id === pageId);
        if (!page) return;
        set({ activePageId: pageId, blocks: page.shapes, revision: s.revision + 1 });
      },

      addPage(name) {
        const s = get();
        const before = { pages: s.pages, active: s.activePageId };
        const page = createPageRecord(name ?? `Page ${s.pages.length + 1}`);
        const pages = [...s.pages, page];
        set({
          pages,
          activePageId: page.id,
          blocks: page.shapes,
          revision: s.revision + 1,
        });
        baseline = snapshotPages(pages);
        pushPageOp('Add page', before, { pages, active: page.id });
        return page.id;
      },

      renamePage(pageId, name) {
        const s = get();
        if (!s.pages.some((p) => p.id === pageId)) return;
        const before = { pages: s.pages, active: s.activePageId };
        const pages = s.pages.map((p) => (p.id === pageId ? { ...p, name } : p));
        set({ pages, revision: s.revision + 1 });
        baseline = snapshotPages(pages);
        pushPageOp('Rename page', before, { pages, active: s.activePageId });
      },

      removePage(pageId) {
        const s = get();
        if (s.pages.length <= 1 || !s.pages.some((p) => p.id === pageId)) return false;
        const before = { pages: s.pages, active: s.activePageId };
        const pages = s.pages.filter((p) => p.id !== pageId);
        const activePageId = pageId === s.activePageId ? pages[0].id : s.activePageId;
        set({
          pages,
          activePageId,
          blocks: pages.find((p) => p.id === activePageId)?.shapes ?? pages[0].shapes,
          revision: s.revision + 1,
        });
        baseline = snapshotPages(pages);
        pushPageOp('Delete page', before, { pages, active: activePageId });
        return true;
      },

      duplicatePage(pageId, name) {
        const s = get();
        const src = s.pages.find((p) => p.id === pageId);
        if (!src) return null;
        const before = { pages: s.pages, active: s.activePageId };
        const { clones } = cloneShapes(src.shapes, canvasId);
        const page: CanvasPageRecord = { id: createPageRecord().id, name: name ?? `${src.name} copy`, shapes: clones };
        const idx = s.pages.findIndex((p) => p.id === pageId);
        const pages = [...s.pages.slice(0, idx + 1), page, ...s.pages.slice(idx + 1)];
        set({
          pages,
          activePageId: page.id,
          blocks: page.shapes,
          revision: s.revision + 1,
        });
        baseline = snapshotPages(pages);
        pushPageOp('Duplicate page', before, { pages, active: page.id });
        return page.id;
      },

      // ── history ───────────────────────────────────────────────────────

      mark(opts) {
        const s = get();
        const after = snapshotPages(s.pages);
        const diff = diffSnapshots(baseline, after);
        if (!diff) return;
        history.push(
          { pageId: s.activePageId, label: opts?.label, before: diff.before, after: diff.after },
          opts,
        );
        baseline = after;
        set(historyFlags());
      },

      undo() {
        const entry = history.undo();
        if (entry) {
          if (entry.pagesBefore) {
            set(restorePages(get(), entry.pagesBefore, entry.activeBefore ?? entry.pageId));
          } else {
            set(applyShapeMap(get(), entry.before, entry.pageId));
          }
          baseline = snapshotPages(get().pages);
        }
        set(historyFlags());
        return !!entry;
      },

      redo() {
        const entry = history.redo();
        if (entry) {
          if (entry.pagesAfter) {
            set(restorePages(get(), entry.pagesAfter, entry.activeAfter ?? entry.pageId));
          } else {
            set(applyShapeMap(get(), entry.after, entry.pageId));
          }
          baseline = snapshotPages(get().pages);
        }
        set(historyFlags());
        return !!entry;
      },

      clearHistory() {
        history.clear();
        baseline = snapshotPages(get().pages);
        set(historyFlags());
      },

      run(label, fn) {
        const result = fn();
        get().mark({ label });
        return result;
      },
    };
  });

  return store;
}

function documentOf(s: CanvasEngineState): CanvasDocument {
  return {
    id: s.id,
    background: s.background,
    pages: s.pages,
    activePageId: s.activePageId,
    camera: s.camera,
  };
}

function stampPages(pages: CanvasPageRecord[], canvasId: string): CanvasPageRecord[] {
  return pages.map((p) => ({ ...p, shapes: stamp(canvasId, p.shapes) }));
}

function createDocumentSafe(initial?: Partial<CanvasDocument> & { id: string }): CanvasDocument {
  const page = createPageRecord('Page 1');
  return {
    id: initial?.id ?? 'unknown',
    background: initial?.background ?? {},
    pages: initial?.pages && initial.pages.length > 0 ? initial.pages : [page],
    activePageId: initial?.activePageId ?? (initial?.pages?.[0]?.id ?? page.id),
    camera: initial?.camera ?? { ...DEFAULT_CAMERA },
  };
}
