/**
 * Pure text measuring + label layout for the server-side board renderer (S8.1).
 *
 * The board UI measures text with the DOM (`measureTextSize` in CanvasTextElement),
 * which does not exist in route handlers. This module mirrors `src/lib/canvas/boundText.ts`
 * with character-width estimates (sans 0.55 / serif 0.50 / mono 0.60 of the font size —
 * the same fallback ratios the DOM measurer uses when no DOM is available), keeping the
 * same line height, padding and arrow-label max width so exports read like the board.
 */
import type { EditorBlock } from '@/data/store.types';

export const TEXT_LINE_HEIGHT = 1.25;
export const LABEL_PADDING = 12;
export const ARROW_LABEL_MAX_WIDTH = 200;

export function fontFactor(family?: string | null): number {
  if (family === 'serif') return 0.5;
  if (family === 'mono') return 0.6;
  return 0.55;
}

export function estimateTextSize(text: string, fontSize: number, family?: string | null): { width: number; height: number } {
  const lines = (text ?? '').split('\n');
  const longest = Math.max(...lines.map((l) => l.length), 1);
  return {
    width: longest * fontSize * fontFactor(family),
    height: Math.max(lines.length, 1) * fontSize * TEXT_LINE_HEIGHT,
  };
}

/** Greedy word-wrap against a max width (same algorithm as boundText.wrapText). */
export function wrapTextPure(text: string, fontSize: number, maxWidth: number, family?: string | null): string {
  const out: string[] = [];
  for (const rawLine of (text ?? '').split('\n')) {
    const words = rawLine.split(' ');
    let line = '';
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w;
      if (estimateTextSize(candidate, fontSize, family).width <= maxWidth || !line) line = candidate;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out.join('\n');
}

export interface LabelBox { x: number; y: number; width: number; height: number; wrapped: string }

/** Label layout inside a containing shape (mirrors boundText.layoutLabelInShape). */
export function layoutLabelInShapePure(
  container: Pick<EditorBlock, 'x' | 'y' | 'width' | 'height'>,
  fontSize: number,
  text: string,
  opts?: { fontFamily?: string | null; verticalAlign?: 'top' | 'middle' | 'bottom'; align?: 'left' | 'center' | 'right' },
): LabelBox {
  const cw = container.width ?? 0;
  const ch = container.height ?? 0;
  const maxW = Math.max(cw - 2 * LABEL_PADDING, fontSize);
  const wrapped = wrapTextPure(text, fontSize, maxW, opts?.fontFamily);
  const size = estimateTextSize(wrapped, fontSize, opts?.fontFamily);
  const width = Math.min(size.width, maxW);
  const height = size.height;
  const neededH = height + 2 * LABEL_PADDING;
  const effectiveH = neededH > ch ? neededH : ch;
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
  return { x, y, width, height, wrapped };
}

export function pathMidpointPure(pts: [number, number][]): [number, number] {
  if (pts.length === 0) return [0, 0];
  if (pts.length === 1) return pts[0];
  let total = 0;
  const segs: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    segs.push(d);
    total += d;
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

/** Label layout centred on an arrow/line path (mirrors boundText.layoutLabelOnPath). */
export function layoutLabelOnPathPure(
  pts: [number, number][],
  fontSize: number,
  text: string,
  family?: string | null,
): LabelBox {
  const [mx, my] = pathMidpointPure(pts);
  const wrapped = wrapTextPure(text, fontSize, ARROW_LABEL_MAX_WIDTH, family);
  const size = estimateTextSize(wrapped, fontSize, family);
  const width = Math.min(size.width, ARROW_LABEL_MAX_WIDTH);
  const height = size.height;
  return { x: mx - width / 2, y: my - height / 2, width, height, wrapped };
}
