import type { ArrowBinding, EditorBlock } from '@/data/store.types';

/**
 * Canvas engine records (whiteboard S1, docs/whiteboard-scope.md §3).
 *
 * The engine owns a `CanvasDocument`: pages of shapes plus bindings as first-class
 * records. In memory an arrow still carries its `startBinding`/`endBinding` inside the
 * shape record (every canvas component reads them that way); `splitBindings` lifts
 * them into binding records for the vault file and `attachBindings` puts them back.
 */

export const CANVAS_DOCUMENT_VERSION = 2 as const;

export interface CanvasBackground {
  color?: string;
  opacity?: number;
  pattern?: 'none' | 'grid' | 'dots';
  patternOpacity?: number;
  patternColor?: string;
}

export interface CanvasCamera {
  x: number;
  y: number;
  scale: number;
}

export const DEFAULT_CAMERA: CanvasCamera = { x: 0, y: 0, scale: 1 };

export type CanvasBindingEnd = 'start' | 'end';
export type CanvasBindingSide = 'top' | 'right' | 'bottom' | 'left';

/** A connector endpoint attached to a shape. One row per bound arrow end. */
export interface CanvasBindingRecord {
  id: string;
  /** The arrow / line shape that owns this endpoint. */
  shapeId: string;
  end: CanvasBindingEnd;
  /** The shape the endpoint is attached to. */
  targetId: string;
  focus?: number;
  gap?: number;
  fixedPoint?: [number, number];
  side?: CanvasBindingSide;
}

export interface CanvasPageRecord {
  id: string;
  name: string;
  /** Shapes of this page, already stamped with `canvasId` at runtime. */
  shapes: EditorBlock[];
}

export interface CanvasDocument {
  id: string;
  background: CanvasBackground;
  pages: CanvasPageRecord[];
  activePageId: string;
  camera: CanvasCamera;
}

let pageCounter = 0;

export function newPageId(): string {
  pageCounter += 1;
  return `pg_${Date.now().toString(36)}_${pageCounter}`;
}

export function createPageRecord(name = 'Page 1', id?: string): CanvasPageRecord {
  return { id: id ?? newPageId(), name, shapes: [] };
}

export function createDocument(id: string, opts?: Partial<Pick<CanvasDocument, 'background'>>): CanvasDocument {
  const page = createPageRecord('Page 1');
  return {
    id,
    background: opts?.background ?? {},
    pages: [page],
    activePageId: page.id,
    camera: { ...DEFAULT_CAMERA },
  };
}

function bindingToRecord(shapeId: string, end: CanvasBindingEnd, b: ArrowBinding): CanvasBindingRecord {
  const rec: CanvasBindingRecord = { id: `b_${shapeId}_${end}`, shapeId, end, targetId: b.blockId };
  if (b.focus !== undefined) rec.focus = b.focus;
  if (b.gap !== undefined) rec.gap = b.gap;
  if (b.fixedPoint !== undefined) rec.fixedPoint = b.fixedPoint;
  if (b.side !== undefined) rec.side = b.side;
  return rec;
}

function bindingFromRecord(rec: CanvasBindingRecord): ArrowBinding {
  const b: ArrowBinding = { blockId: rec.targetId };
  if (rec.focus !== undefined) b.focus = rec.focus;
  if (rec.gap !== undefined) b.gap = rec.gap;
  if (rec.fixedPoint !== undefined) b.fixedPoint = rec.fixedPoint;
  if (rec.side !== undefined) b.side = rec.side;
  return b;
}

/**
 * Shapes → storage shapes (no `canvasId`, no embedded bindings) + binding records.
 * Input blocks are not mutated.
 */
export function splitBindings(shapes: EditorBlock[]): { shapes: EditorBlock[]; bindings: CanvasBindingRecord[] } {
  const bindings: CanvasBindingRecord[] = [];
  const out = shapes.map((shape) => {
    const { canvasId: _canvasId, startBinding, endBinding, ...rest } = shape as EditorBlock & Record<string, unknown>;
    if (startBinding) bindings.push(bindingToRecord(shape.id, 'start', startBinding));
    if (endBinding) bindings.push(bindingToRecord(shape.id, 'end', endBinding));
    return rest as EditorBlock;
  });
  return { shapes: out, bindings };
}

/** Binding records → embedded `startBinding` / `endBinding` on their owning shapes. */
export function attachBindings(shapes: EditorBlock[], bindings: CanvasBindingRecord[]): EditorBlock[] {
  if (bindings.length === 0) return shapes;
  const byShape = new Map<string, { start?: CanvasBindingRecord; end?: CanvasBindingRecord }>();
  for (const rec of bindings) {
    const slot = byShape.get(rec.shapeId) ?? {};
    slot[rec.end] = rec;
    byShape.set(rec.shapeId, slot);
  }
  return shapes.map((shape) => {
    const slot = byShape.get(shape.id);
    if (!slot) return shape;
    return {
      ...shape,
      ...(slot.start ? { startBinding: bindingFromRecord(slot.start) } : {}),
      ...(slot.end ? { endBinding: bindingFromRecord(slot.end) } : {}),
    };
  });
}
