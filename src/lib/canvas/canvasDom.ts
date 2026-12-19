/** The container holding every canvas-rendered block. Siblings of it (the layers panel, the
 *  toolbars) are deliberately outside. */
const CANVAS_ROOT_ID = 'canvas-viewport-content';

/**
 * The canvas-rendered DOM nodes for a block id.
 *
 * Block ids are NOT unique in the document: the layers panel gives each of its rows
 * `id={block.id}` too (CanvasLayersPanel.tsx), so a bare
 * `document.querySelectorAll('[id="…"]')` also matches the panel row. Imperative drag code used
 * exactly that, and then applied the drag's translate3d to whatever it found — which is why
 * dragging a shape on the canvas visibly dragged its row sideways in the layers panel and left
 * the panel horizontally scrolled.
 *
 * Scoping every lookup to the canvas container makes the collision structurally impossible
 * rather than relying on each call site to remember.
 */
export function canvasNodesForBlock(id: string): (HTMLElement | SVGElement)[] {
  const root = document.getElementById(CANVAS_ROOT_ID);
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement | SVGElement>(`[id="${id}"]`));
}

/**
 * The SVG group a shape/arrow renders into, for imperative geometry updates during a gesture.
 *
 * `document.getElementById(block.id)` cannot be used: the layers panel renders BEFORE the canvas
 * viewport in the document, so its row — which carries the same id — wins the lookup, and every
 * `gEl.querySelector('rect' | 'ellipse' | …)` beneath it silently returns null. That is why live
 * resize previews did nothing until the gesture was released.
 */
export function canvasSvgGroupForBlock(id: string): SVGGElement | null {
  const root = document.getElementById(CANVAS_ROOT_ID);
  return root?.querySelector<SVGGElement>(`g[id="${id}"]`) ?? null;
}
