import type { EditorBlock, ShapeKind, ArrowBinding, ArrowheadStyle } from '@/data/store.types';

/**
 * v1 canvas files store Excalidraw-shaped elements (decision #19's scene). This is the
 * read-side mapper used once when an old file is loaded: element → Flowr shape record.
 * The write side (shape → Excalidraw element) is gone — v2 files store Flowr shapes.
 */

interface RawBlock extends EditorBlock {
  __raw?: unknown;
}

const EXCALIDRAW_TO_SHAPE: Record<string, ShapeKind> = {
  rectangle: 'rect', ellipse: 'ellipse', diamond: 'diamond',
  line: 'line', arrow: 'arrow', freedraw: 'freedraw',
};
const LINEAR: ShapeKind[] = ['line', 'arrow', 'freedraw'];

const mapBindingIn = (b: any): ArrowBinding | undefined =>
  b?.elementId
    ? {
        blockId: b.elementId,
        ...(b.focus != null ? { focus: b.focus } : {}),
        ...(b.gap != null ? { gap: b.gap } : {}),
        ...(b.fixedPoint != null ? { fixedPoint: b.fixedPoint as [number, number] } : {}),
      }
    : undefined;

export function v1ElementToShape(el: any, index: number, canvasId = ''): EditorBlock {
  const styleRest = el.customData?.flowr?.styleRest;
  const blockRest = el.customData?.flowr?.blockRest;
  const style: Record<string, unknown> = {
    stroke: el.strokeColor,
    fill: el.backgroundColor === 'transparent' ? undefined : el.backgroundColor,
    fillOpacity: el.backgroundColor === 'transparent' ? 0 : 1,
    strokeWidth: el.strokeWidth,
    strokeStyle: el.strokeStyle,
    opacity: (el.opacity ?? 100) / 100,
    rotation: ((el.angle ?? 0) * 180) / Math.PI,
    locked: el.locked ?? false,
    ...(el.roundness?.type === 3 ? { roundCorners: true } : {}),
    ...(styleRest ?? {}),
  };

  const common: EditorBlock = {
    id: el.id, type: 'shape', content: '', canvasId,
    x: el.x ?? 0, y: el.y ?? 0, width: el.width ?? 0, height: el.height ?? 0,
    zIndex: index,
    canvasStyleExt: style,
    ...(el.groupIds?.[0] ? { groupId: el.groupIds[0] } : {}),
    ...(el.frameId ? { parentId: el.frameId } : {}),
    ...(blockRest ?? {}),
  };

  if (EXCALIDRAW_TO_SHAPE[el.type]) {
    const shapeKind = EXCALIDRAW_TO_SHAPE[el.type];
    const block: EditorBlock = { ...common, shapeKind };
    if (LINEAR.includes(shapeKind)) {
      block.points = (el.points ?? []).map(
        (p: [number, number]) => [p[0] + (el.x ?? 0), p[1] + (el.y ?? 0)] as [number, number],
      );
      block.x = 0; block.y = 0; block.width = 0; block.height = 0;
      block.startBinding = mapBindingIn(el.startBinding);
      block.endBinding = mapBindingIn(el.endBinding);
      block.pathMode = el.elbowed ? 'elbow' : el.roundness?.type === 2 ? 'curved' : undefined;
      const flowrHeads = el.customData?.flowr;
      const defaultHead: ArrowheadStyle = { type: 'none' };
      block.startArrowhead =
        flowrHeads?.startArrowhead ?? (el.startArrowhead ? ({ type: 'filled-triangle', size: 1 } as ArrowheadStyle) : defaultHead);
      block.endArrowhead =
        flowrHeads?.endArrowhead ?? (el.endArrowhead ? ({ type: 'filled-triangle', size: 1 } as ArrowheadStyle) : defaultHead);
    }
    return block;
  }

  if (el.type === 'text') {
    return {
      ...common, type: 'text', content: el.text ?? '',
      fontSize: el.fontSize ?? 20, textAlign: el.textAlign ?? 'left',
      ...(el.containerId ? { containerId: el.containerId } : {}),
    };
  }

  if (el.type === 'image') {
    const kind: 'image' | 'video' = el.customData?.flowr?.kind === 'video' ? 'video' : 'image';
    return { ...common, type: kind, content: '', mediaUrl: el.customData?.flowr?.src ?? undefined };
  }

  if (el.type === 'frame') {
    return { ...common, type: 'frame', content: el.name ?? 'Section' };
  }

  if (el.customData?.flowr?.storeBlock) {
    // A store block type without a dedicated Excalidraw analogue: restore verbatim, but keep
    // zIndex/canvasId in sync with the file's current position/entity.
    const stored = el.customData.flowr.storeBlock as EditorBlock;
    return { ...stored, id: el.id, canvasId, zIndex: index };
  }

  // Unknown element from a foreign/future tool: preserved raw so nothing is lost on migration.
  return { ...common, type: 'shape', shapeKind: undefined, __raw: el } as RawBlock;
}
