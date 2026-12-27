import type { EditorBlock } from '@/data/store.types';
import { measureTextSize } from '@/components/canvas/CanvasTextElement';

export const LABEL_PADDING = 12;

export function getBoundText(containerBlockId: string, blocks: EditorBlock[]): EditorBlock | undefined {
  return blocks.find(b => b.type === 'text' && b.containerId === containerBlockId);
}

/** Greedy word-wrap against a max width using the DOM measurer (font-aware since S5). */
export function wrapText(text: string, fontSize: number, maxWidth: number, fontFamily?: string): string {
  const out: string[] = [];
  for (const rawLine of text.split('\n')) {
    const words = rawLine.split(' ');
    let line = '';
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w;
      if (measureTextSize(candidate, fontSize, fontFamily).width <= maxWidth || !line) line = candidate;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out.join('\n');
}

export function layoutLabelInShape(
  container: EditorBlock,
  fontSize: number,
  text: string,
  opts?: { fontFamily?: string; verticalAlign?: 'top' | 'middle' | 'bottom'; align?: 'left' | 'center' | 'right' },
): { x: number; y: number; width: number; height: number; wrapped: string; containerGrowsTo?: number } {
  const cw = container.width ?? 0, ch = container.height ?? 0;
  const maxW = Math.max(cw - 2 * LABEL_PADDING, fontSize);
  const wrapped = wrapText(text, fontSize, maxW, opts?.fontFamily);
  const size = measureTextSize(wrapped, fontSize, opts?.fontFamily);
  const width = Math.min(size.width, maxW);
  const height = size.height;
  const neededH = height + 2 * LABEL_PADDING;
  const containerGrowsTo = neededH > ch ? neededH : undefined;
  const effectiveH = containerGrowsTo ?? ch;
  // Vertical alignment inside the shape (S5): middle is the historical behaviour.
  const vAlign = opts?.verticalAlign ?? 'middle';
  const y = vAlign === 'top'
    ? (container.y ?? 0) + LABEL_PADDING
    : vAlign === 'bottom'
      ? (container.y ?? 0) + effectiveH - height - LABEL_PADDING
      : (container.y ?? 0) + (effectiveH - height) / 2;
  const align = opts?.align ?? 'center';
  const x = align === 'left'
    ? (container.x ?? 0) + LABEL_PADDING
    : align === 'right'
      ? (container.x ?? 0) + cw - LABEL_PADDING - width
      : (container.x ?? 0) + (cw - width) / 2;
  return {
    x,
    y,
    width, height, wrapped, containerGrowsTo,
  };
}

export function pathMidpoint(pts: [number, number][]): [number, number] {
  if (pts.length === 0) return [0, 0];
  if (pts.length === 1) return pts[0];
  let total = 0;
  const segs: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    segs.push(d); total += d;
  }
  let half = total / 2;
  for (let i = 0; i < segs.length; i++) {
    if (half <= segs[i]) {
      const t = segs[i] === 0 ? 0 : half / segs[i];
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
    half -= segs[i];
  }
  return pts[pts.length - 1];
}

/**
 * Max width an arrow label wraps to. A shape label wraps against its container's width, but
 * an arrow has no natural width, so this is fixed: deriving it from path length would make
 * the label reflow while the arrow is dragged, which reads as jitter.
 */
export const ARROW_LABEL_MAX_WIDTH = 200;

/**
 * Layout for a label bound to an arrow/line: measured, wrapped, and centered on the path
 * midpoint. The arrow-side counterpart to layoutLabelInShape — without this the chip stayed
 * at its creation size of 20x26 no matter how much text it held.
 */
export function layoutLabelOnPath(
  pts: [number, number][],
  fontSize: number,
  text: string,
  fontFamily?: string,
): { x: number; y: number; width: number; height: number; wrapped: string } {
  const [mx, my] = pathMidpoint(pts);
  const wrapped = wrapText(text, fontSize, ARROW_LABEL_MAX_WIDTH, fontFamily);
  const size = measureTextSize(wrapped, fontSize, fontFamily);
  const width = Math.min(size.width, ARROW_LABEL_MAX_WIDTH);
  const height = size.height;
  return { x: mx - width / 2, y: my - height / 2, width, height, wrapped };
}

/** Breathing room between the label's text box and the cut ends of the line behind it. */
export const ARROW_LABEL_MASK_PADDING = 6;

interface Rect { x: number; y: number; width: number; height: number }

/** The rect to knock out of the visible arrow path so the line doesn't run under the label. */
export function labelMaskRect(layout: Rect): Rect {
  return {
    x: layout.x - ARROW_LABEL_MASK_PADDING,
    y: layout.y - ARROW_LABEL_MASK_PADDING,
    width: layout.width + 2 * ARROW_LABEL_MASK_PADDING,
    height: layout.height + 2 * ARROW_LABEL_MASK_PADDING,
  };
}

/** How far past the path's bounds the mask region extends. */
const MASK_REGION_MARGIN = 1000;

/**
 * The <mask> element's region, in user space.
 *
 * This MUST be set explicitly. A mask's x/y/width/height default to -10%/-10%/120%/120%,
 * and under maskUnits="userSpaceOnUse" those percentages resolve against the SVG viewport —
 * but the canvas SVG has no viewBox and deliberately draws outside its viewport via
 * overflow-visible. Anything falling outside the region is masked away, so the default
 * silently erased whole stretches of arrow rather than just the label's footprint.
 */
export function labelMaskRegion(pathBounds: Rect): Rect {
  return {
    x: pathBounds.x - MASK_REGION_MARGIN,
    y: pathBounds.y - MASK_REGION_MARGIN,
    width: pathBounds.width + 2 * MASK_REGION_MARGIN,
    height: pathBounds.height + 2 * MASK_REGION_MARGIN,
  };
}

/**
 * Whether gapping is worth doing. On a very short arrow the label box can cover the entire
 * path, which would mask the line out of existence — better to draw it ungapped than to make
 * the arrow disappear.
 */
export function shouldGapPathForLabel(maskRect: Rect, pathBounds: Rect): boolean {
  const covers =
    maskRect.x <= pathBounds.x &&
    maskRect.y <= pathBounds.y &&
    maskRect.x + maskRect.width >= pathBounds.x + pathBounds.width &&
    maskRect.y + maskRect.height >= pathBounds.y + pathBounds.height;
  return !covers;
}
