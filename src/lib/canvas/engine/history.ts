import type { EditorBlock } from '@/data/store.types';
import type { CanvasPageRecord } from './records';

/**
 * Canvas history — undo/redo over shape-level marks (whiteboard S1).
 *
 * Unlike the old full-array snapshots (`useCanvasHistory`, 100 whole-board copies),
 * one entry stores only the shapes whose state actually changed: `before[id]` and
 * `after[id]` where `null` means "did not exist". Consecutive pushes with the same
 * coalesce key inside the window (arrow-key nudge bursts, typing) merge into one entry.
 */

export type ShapeMap = Record<string, EditorBlock | null>;

export interface CanvasHistoryEntry {
  label?: string;
  key?: string;
  /** Page the action happened on — undo jumps back to it if the user switched pages. */
  pageId: string;
  before: ShapeMap;
  after: ShapeMap;
  /** Page-structure operations (S7): full page list + active page before/after. Set instead of shape diffs. */
  pagesBefore?: CanvasPageRecord[];
  pagesAfter?: CanvasPageRecord[];
  activeBefore?: string;
  activeAfter?: string;
  at: number;
}

export const HISTORY_LIMIT = 200;

/** Snapshot shapes keyed by id (shallow refs — blocks are immutable records). */
export function snapshotShapes(shapes: EditorBlock[]): Map<string, EditorBlock> {
  const map = new Map<string, EditorBlock>();
  for (const s of shapes) map.set(s.id, s);
  return map;
}

/**
 * Diff two snapshots into before/after maps containing only the changed ids.
 * Returns null when nothing changed (identical by JSON — catches in-place nested edits).
 */
export function diffSnapshots(
  before: Map<string, EditorBlock>,
  after: Map<string, EditorBlock>,
): { before: ShapeMap; after: ShapeMap } | null {
  const b: ShapeMap = {};
  const a: ShapeMap = {};
  let changed = false;
  for (const [id, next] of after) {
    const prev = before.get(id);
    if (!prev) {
      b[id] = null;
      a[id] = next;
      changed = true;
    } else if (prev !== next && !sameShape(prev, next)) {
      b[id] = prev;
      a[id] = next;
      changed = true;
    }
  }
  for (const [id, prev] of before) {
    if (!after.has(id)) {
      b[id] = prev;
      a[id] = null;
      changed = true;
    }
  }
  return changed ? { before: b, after: a } : null;
}

export function sameShape(a: EditorBlock, b: EditorBlock): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
}

export interface PushOptions {
  label?: string;
  /** Same key within the window merges into the previous entry. */
  key?: string;
  windowMs?: number;
  now?: number;
}

export class CanvasHistory {
  private entries: CanvasHistoryEntry[] = [];
  private index = 0;

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.entries.length;
  }

  get size(): number {
    return this.entries.length;
  }

  /** Entry `undo()` would revert (null when there is nothing to undo) — drives "Undo <label>" UI. */
  peekUndo(): CanvasHistoryEntry | null {
    return this.index > 0 ? this.entries[this.index - 1] : null;
  }

  /** Entry `redo()` would re-apply (null when there is nothing to redo). */
  peekRedo(): CanvasHistoryEntry | null {
    return this.index < this.entries.length ? this.entries[this.index] : null;
  }

  push(entry: Omit<CanvasHistoryEntry, 'at'> & { at?: number }, opts?: PushOptions): void {
    const at = opts?.now ?? entry.at ?? Date.now();
    // Drop the redo tail — a new action invalidates anything undone.
    if (this.index < this.entries.length) this.entries.length = this.index;

    const key = opts?.key;
    const windowMs = opts?.windowMs ?? 0;
    const last = this.entries[this.entries.length - 1];
    if (
      key &&
      last &&
      last.key === key &&
      last.pageId === entry.pageId &&
      at - last.at <= windowMs &&
      !entry.pagesBefore &&
      !last.pagesBefore
    ) {
      // Merge: keep the original `before`, take the new `after`, drop ids that are back to
      // where they started so the merged entry stays minimal.
      const mergedBefore: ShapeMap = { ...last.before };
      const mergedAfter: ShapeMap = { ...last.after };
      for (const id of Object.keys(entry.after)) {
        mergedAfter[id] = entry.after[id];
        if (!(id in mergedBefore)) {
          mergedBefore[id] = entry.before[id] === undefined ? null : entry.before[id];
        }
        const b = mergedBefore[id];
        const a = mergedAfter[id];
        if (b === null && a === null) {
          delete mergedBefore[id];
          delete mergedAfter[id];
        } else if (b !== null && a !== null && sameShape(b, a)) {
          delete mergedBefore[id];
          delete mergedAfter[id];
        }
      }
      last.before = mergedBefore;
      last.after = mergedAfter;
      last.at = at;
      return;
    }

    this.entries.push({ ...entry, key, at });
    if (this.entries.length > HISTORY_LIMIT) this.entries.shift();
    this.index = this.entries.length;
  }

  undo(): CanvasHistoryEntry | null {
    if (this.index <= 0) return null;
    this.index -= 1;
    return this.entries[this.index];
  }

  redo(): CanvasHistoryEntry | null {
    if (this.index >= this.entries.length) return null;
    const entry = this.entries[this.index];
    this.index += 1;
    return entry;
  }

  clear(): void {
    this.entries = [];
    this.index = 0;
  }
}
