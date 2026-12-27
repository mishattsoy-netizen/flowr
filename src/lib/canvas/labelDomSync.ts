import type { EditorBlock } from '@/data/store.types';
import { getBoundText, layoutLabelOnPath, labelMaskRect } from './boundText';
import { canvasNodesForBlock } from './canvasDom';

/**
 * Keeps an arrow's bound label — and the mask that gaps the line behind it — in step with an
 * imperative drag.
 *
 * Both are React-rendered from store state, and the arrow drag paths deliberately don't touch
 * the store until pointerup (see the 120fps comments in useBindingDrag / VectorPath). The label
 * lives in its own DOM node outside the arrow's <g>, so nothing moved it mid-gesture: it sat
 * still and then snapped into place on drop.
 *
 * Mirrors the existing pattern in useDrag, which already patches bound arrows' path elements
 * during a drag for the same reason.
 */
export function syncArrowLabelDom(
  arrowId: string,
  pts: [number, number][],
  allBlocks: EditorBlock[],
): void {
  const label = getBoundText(arrowId, allBlocks);
  if (!label || !(label.content ?? '').trim()) return;

  const layout = layoutLabelOnPath(pts, label.fontSize ?? 16, label.content ?? '', label.fontFamily);

  // Scoped to the canvas container, and every match updated: block ids are not unique in the
  // document — the layers panel gives its rows the same id, and a frame member renders both as
  // a CanvasBlock div and (for arrows) an SVG group. getElementById would pick whichever came
  // first, and an unscoped query would drag the panel row around.
  const els = canvasNodesForBlock(label.id);
  els.forEach(el => {
    el.style.left = `${layout.x}px`;
    el.style.top = `${layout.y}px`;
    el.style.width = `${layout.width}px`;
    el.style.height = `${layout.height}px`;
  });
  if (els.length === 0 && typeof console !== 'undefined') {
    // Loud on purpose: silently skipping is what made this hard to diagnose the first time.
    console.warn(`[canvas] arrow label ${label.id} has no DOM node — it will not track this drag`);
  }

  // The mask region (the white rect) is deliberately not updated: it's generously oversized
  // around the path bounds, so it stays valid for the whole gesture.
  const maskEl = document.querySelector(`rect[data-label-mask="${arrowId}"]`);
  if (maskEl) {
    const r = labelMaskRect(layout);
    maskEl.setAttribute('x', String(r.x));
    maskEl.setAttribute('y', String(r.y));
    maskEl.setAttribute('width', String(r.width));
    maskEl.setAttribute('height', String(r.height));
  }
}
