/**
 * Board page → standalone SVG (S8.1). Pure: no DOM, no React, no fs — runs in route handlers
 * and tests. Mirrors the board's own renderer rules (geo shapes, sticky, arrows with bindings
 * and waypoints, bound labels + contrast, frames, text blocks) closely enough that an export
 * reads like the board screenshot.
 */
import type { ArrowBinding, EditorBlock, CanvasStyleExt } from '@/data/store.types';
import type { CanvasBackground } from '@/lib/canvas/engine/records';
import { geoOverlayPaths, geoPathData, isGeoShapeKind } from '@/lib/canvas/geoShapes';
import { getCornerRadius } from '@/lib/geometry/outline';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { buildArrowPaths, computeRenderPoints } from '@/lib/geometry/arrowPath';
import { resolveArrowStroke, arrowDashArray, DEFAULT_ARROW_STROKE } from '@/lib/canvas/arrowDraw';
import { arrowheadStrokeWidth } from '@/lib/geometry/arrowheads';
import { textFontCss } from '@/lib/canvas/textFonts';
import { effectiveLabelColor } from '@/lib/canvas/labelColor';
import { DEFAULT_FONT_STACK, FALLBACK_TEXT, canvasBackgroundCss, linearStroke, resolveCanvasColor } from './tokens';
import {
  LABEL_PADDING,
  TEXT_LINE_HEIGHT,
  estimateTextSize,
  layoutLabelInShapePure,
  layoutLabelOnPathPure,
  wrapTextPure,
} from './pureText';

export interface PageBindingRecord {
  id?: string;
  shapeId: string;
  end: 'start' | 'end';
  targetId: string;
  focus?: number;
  gap?: number;
  fixedPoint?: [number, number];
  side?: 'top' | 'right' | 'bottom' | 'left';
}

export interface RenderPageInput {
  shapes: EditorBlock[];
  bindings?: PageBindingRecord[];
}

export interface RenderPageOptions {
  background?: CanvasBackground;
  /** Margin around the content box in canvas units (default 24; ignored when frames define the page). */
  padding?: number;
  /** Draw frame outlines/titles (authoring guides). Default false: exports are the artwork only. */
  includeFrames?: boolean;
  /** Optional media resolver — returns a data: URI for an image/video block, or null. */
  resolveMedia?: (block: EditorBlock) => string | null;
}

export interface RenderedPageSvg {
  svg: string;
  width: number;
  height: number;
  background: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (n: number) => String(Math.round(n * 100) / 100);
const isLinear = (b: EditorBlock) => b.type === 'shape' && ['arrow', 'line', 'freedraw'].includes(b.shapeKind ?? '');
const isBoundLabel = (b: EditorBlock) => b.type === 'text' && !!b.containerId;
const isHidden = (b: EditorBlock) => (b.canvasStyleExt?.opacity ?? 1) === 0;
const fontStack = (family?: string | null) => {
  const css = textFontCss(family);
  return css === 'inherit' ? DEFAULT_FONT_STACK : css;
};

/** Lift separate binding records back onto their arrow/line (the file keeps them apart). */
function attachBindings(shapes: EditorBlock[], bindings?: PageBindingRecord[]): EditorBlock[] {
  const out = shapes.map((s) => ({ ...s }));
  for (const b of bindings ?? []) {
    const shape = out.find((s) => s.id === b.shapeId);
    if (!shape) continue;
    const binding: ArrowBinding = { blockId: b.targetId };
    if (b.focus != null) binding.focus = b.focus;
    if (b.gap != null) binding.gap = b.gap;
    if (b.fixedPoint) binding.fixedPoint = b.fixedPoint;
    if (b.side) binding.side = b.side;
    if (b.end === 'start') shape.startBinding = binding;
    else shape.endBinding = binding;
  }
  return out;
}

function rotationTransform(block: EditorBlock, cx: number, cy: number): string | null {
  const style = block.canvasStyleExt;
  const rot = style?.rotation ?? 0;
  const fx = style?.flipH ? -1 : 1;
  const fy = style?.flipV ? -1 : 1;
  if (!rot && fx === 1 && fy === 1) return null;
  return `translate(${n2(cx)} ${n2(cy)}) rotate(${n2(rot)}) scale(${fx} ${fy}) translate(${n2(-cx)} ${n2(-cy)})`;
}

function svgTextLines(
  text: string,
  box: { x: number; y: number; width: number },
  fontSize: number,
  family: string | null | undefined,
  color: string,
  anchor: 'start' | 'middle' | 'end',
  explicitAlignX?: number,
): string {
  const lines = text.split('\n');
  const lh = fontSize * TEXT_LINE_HEIGHT;
  const x = explicitAlignX ?? (anchor === 'start' ? box.x : anchor === 'middle' ? box.x + box.width / 2 : box.x + box.width);
  return lines
    .map((line, i) => {
      const y = box.y + i * lh + fontSize * 0.95;
      return `<text x="${n2(x)}" y="${n2(y)}" font-family="${esc(fontStack(family))}" font-size="${n2(fontSize)}" fill="${esc(color)}" text-anchor="${anchor}" xml:space="preserve">${esc(line || ' ')}</text>`;
    })
    .join('');
}

interface Bounds { minX: number; minY: number; maxX: number; maxY: number }
const emptyBounds = (): Bounds => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
const grow = (b: Bounds, x: number, y: number, w: number, h: number) => {
  b.minX = Math.min(b.minX, x);
  b.minY = Math.min(b.minY, y);
  b.maxX = Math.max(b.maxX, x + w);
  b.maxY = Math.max(b.maxY, y + h);
};
const growPts = (b: Bounds, pts: [number, number][], pad: number) => {
  for (const [x, y] of pts) grow(b, x - pad, y - pad, pad * 2, pad * 2);
};

function rectOfShape(block: EditorBlock): { x: number; y: number; w: number; h: number } {
  return { x: block.x ?? 0, y: block.y ?? 0, w: block.width ?? 100, h: block.height ?? 60 };
}

/** Text layout for a free-standing text block (wrap only when fixed-width). */
function freeTextLayout(block: EditorBlock): { x: number; y: number; width: number; height: number; wrapped: string; fontSize: number } {
  const fontSize = block.fontSize ?? 20;
  const family = block.fontFamily;
  const text = block.content ?? '';
  if (block.fixedWidth) {
    const width = Math.max(block.width ?? 0, fontSize);
    const wrapped = wrapTextPure(text, fontSize, width, family);
    const size = estimateTextSize(wrapped, fontSize, family);
    return { x: block.x ?? 0, y: block.y ?? 0, width, height: Math.max(size.height, block.height ?? 0), wrapped, fontSize };
  }
  const est = estimateTextSize(text, fontSize, family);
  return {
    x: block.x ?? 0,
    y: block.y ?? 0,
    width: Math.max(est.width, block.width ?? 0),
    height: Math.max(est.height, block.height ?? 0),
    wrapped: text,
    fontSize,
  };
}

export function renderPageSvg(input: RenderPageInput, opts: RenderPageOptions = {}): RenderedPageSvg {
  const padding = opts.padding ?? 24;
  const background = canvasBackgroundCss(opts.background);
  const blocks = attachBindings(input.shapes ?? [], input.bindings);
  const byId = new Map(blocks.map((b) => [b.id, b]));

  const ordered = blocks
    .map((b, i) => ({ b, i }))
    .sort((a, c) => (a.b.zIndex ?? 0) - (c.b.zIndex ?? 0) || a.i - c.i)
    .map((x) => x.b);

  const getRect = (id: string) => {
    const b = byId.get(id);
    return b ? { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 0, height: b.height ?? 0 } : null;
  };

  const labelsByContainer = new Map<string, EditorBlock>();
  for (const b of blocks) if (isBoundLabel(b) && b.containerId) labelsByContainer.set(b.containerId, b);

  const bounds = emptyBounds();
  const body: string[] = [];

  const drawShapeLabel = (container: EditorBlock, label: EditorBlock, out: string[]): void => {
    const style = container.canvasStyleExt ?? {};
    const fontSize = label.fontSize ?? 20;
    const layout = layoutLabelInShapePure(container, fontSize, label.content ?? '', {
      fontFamily: label.fontFamily,
      verticalAlign: label.verticalAlign,
    });
    const color = resolveCanvasColor(effectiveLabelColor(label.canvasStyleExt?.stroke, style.fill, style.fillOpacity)) ?? FALLBACK_TEXT;
    out.push(svgTextLines(layout.wrapped, { x: layout.x, y: layout.y, width: layout.width }, fontSize, label.fontFamily, color, 'middle'));
    grow(bounds, layout.x, layout.y, layout.width, layout.height);
  };

  const drawShape = (block: EditorBlock): void => {
    const style: CanvasStyleExt = block.canvasStyleExt ?? {};
    const kind = block.shapeKind ?? 'rect';
    const { x, y, w, h } = rectOfShape(block);
    const sw = style.strokeWidth ?? 1.5;
    const opacity = style.opacity ?? 1;
    const r = getCornerRadius(style.roundCorners, w, h);
    const strokeRaw = style.stroke && style.stroke !== 'transparent' ? style.stroke : 'rgba(233,233,226,0.35)';
    const stroke = resolveCanvasColor(strokeRaw) ?? strokeRaw;
    const fillRaw = style.fill ?? 'transparent';
    const fill = fillRaw === 'transparent' || fillRaw === 'none' ? 'none' : (resolveCanvasColor(fillRaw) ?? fillRaw);
    const fillOpacity = fill === 'none' ? 0 : style.fillOpacity ?? 0.15;
    const dash = style.strokeStyle === 'dashed' ? '8 4' : style.strokeStyle === 'dotted' ? '2 4' : undefined;
    const common = `fill="${esc(fill)}" fill-opacity="${n2(fillOpacity)}" stroke="${esc(stroke)}" stroke-width="${n2(sw)}" stroke-opacity="${n2(style.strokeOpacity ?? 1)}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" stroke-linecap="round" opacity="${n2(opacity)}"`;

    const parts: string[] = [];
    if (kind === 'rect') {
      parts.push(`<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${n2(r)}" ry="${n2(r)}" ${common}/>`);
    } else if (kind === 'ellipse') {
      parts.push(`<ellipse cx="${n2(x + w / 2)}" cy="${n2(y + h / 2)}" rx="${n2(w / 2)}" ry="${n2(h / 2)}" ${common}/>`);
    } else if (kind === 'pill') {
      const pr = Math.min(w, h) / 2;
      parts.push(`<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${n2(pr)}" ry="${n2(pr)}" ${common}/>`);
    } else if (kind === 'sticky') {
      const sr = Math.min(12, w * 0.12);
      parts.push(`<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${n2(sr)}" ry="${n2(sr)}" ${common}/>`);
    } else if (kind === 'diamond' || isGeoShapeKind(kind)) {
      parts.push(`<path d="${geoPathData(kind, x, y, w, h, r)}" ${common}/>`);
      for (const d of geoOverlayPaths(kind, x, y, w, h)) {
        parts.push(`<path d="${d}" fill="none" stroke="${esc(stroke)}" stroke-width="${n2(sw)}" stroke-opacity="${n2(style.strokeOpacity ?? 1)}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round" stroke-linejoin="round" opacity="${n2(opacity)}"/>`);
      }
    } else {
      parts.push(`<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${n2(r)}" ry="${n2(r)}" ${common}/>`);
    }
    const label = labelsByContainer.get(block.id);
    let inner = parts.join('');
    if (label && (label.content ?? '').trim()) {
      const labelParts: string[] = [];
      // drawShapeLabel grows global bounds; capture label svg separately.
      const tmp: string[] = [];
      drawShapeLabel(block, label, tmp);
      labelParts.push(...tmp);
      inner += labelParts.join('');
    }
    const tf = rotationTransform(block, x + w / 2, y + h / 2);
    body.push(tf ? `<g transform="${tf}">${inner}</g>` : `<g>${inner}</g>`);
    if (!tf) grow(bounds, x - sw, y - sw, w + sw * 2, h + sw * 2);
    else grow(bounds, x - sw, y - sw, w + sw * 2, h + sw * 2);
  };

  const drawLinear = (block: EditorBlock): void => {
    const style: CanvasStyleExt = block.canvasStyleExt ?? {};
    const pts = resolvePoints(block, blocks);
    const op = style.opacity ?? 1;
    if (pts.length < 2) return;
    const paths = buildArrowPaths(block as Parameters<typeof buildArrowPaths>[0], pts, getRect);
    if (!paths.line) return;
    const renderPts = computeRenderPoints(block as Parameters<typeof computeRenderPoints>[0], pts, getRect);
    const sw = style.strokeWidth || 2;
    const fallback = block.shapeKind === 'line' || block.shapeKind === 'freedraw' ? DEFAULT_ARROW_STROKE : resolveArrowStroke(style);
    const stroke = linearStroke(style, resolveCanvasColor(fallback) ?? fallback);
    const dash = arrowDashArray(style.strokeStyle);
    const parts: string[] = [];
    parts.push(`<path d="${paths.line}" fill="none" stroke="${esc(stroke)}" stroke-width="${n2(sw)}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round" stroke-linejoin="round" opacity="${n2(op)}"/>`);
    const hsw = arrowheadStrokeWidth(sw);
    for (const head of [paths.startHead, paths.endHead]) {
      if (!head) continue;
      // Same rule as ArrowGlyph: fill 'stroke' = solid head in the stroke colour; 'none' = outline only.
      parts.push(`<path d="${head.d}" fill="${head.fill === 'stroke' ? esc(stroke) : 'none'}" stroke="${esc(stroke)}" stroke-width="${n2(hsw)}" stroke-linejoin="round" stroke-linecap="round" opacity="${n2(op)}"/>`);
    }
    const label = labelsByContainer.get(block.id);
    if (label && (label.content ?? '').trim()) {
      const fontSize = label.fontSize ?? 16;
      const layout = layoutLabelOnPathPure(renderPts, fontSize, label.content ?? '', label.fontFamily);
      const color = resolveCanvasColor(label.canvasStyleExt?.stroke) ?? FALLBACK_TEXT;
      // Mask behind the chip (the board cuts a gap in the line; an export paints the page bg).
      parts.push(`<rect x="${n2(layout.x - 3)}" y="${n2(layout.y - 2)}" width="${n2(layout.width + 6)}" height="${n2(layout.height + 4)}" rx="4" fill="${esc(background)}"/>`);
      parts.push(svgTextLines(layout.wrapped, { x: layout.x, y: layout.y, width: layout.width }, fontSize, label.fontFamily, color, 'middle'));
      grow(bounds, layout.x, layout.y, layout.width, layout.height);
    }
    body.push(`<g>${parts.join('')}</g>`);
    growPts(bounds, renderPts, sw * 3 + 6);
  };

  const drawText = (block: EditorBlock): void => {
    const style: CanvasStyleExt = block.canvasStyleExt ?? {};
    const color = resolveCanvasColor(style.stroke) ?? FALLBACK_TEXT;
    const layout = freeTextLayout(block);
    const align = block.textAlign ?? 'left';
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
    const parts = [svgTextLines(layout.wrapped, layout, layout.fontSize, block.fontFamily, color, anchor)];
    const tf = rotationTransform(block, layout.x + layout.width / 2, layout.y + layout.height / 2);
    body.push(tf ? `<g transform="${tf}">${parts.join('')}</g>` : `<g>${parts.join('')}</g>`);
    grow(bounds, layout.x, layout.y, layout.width, layout.height);
  };

  const drawFrame = (block: EditorBlock): void => {
    const { x, y, w, h } = rectOfShape(block);
    const op = block.canvasStyleExt?.opacity ?? 1;
    const parts = [
      `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="12" fill="none" stroke="rgba(233,233,226,0.25)" stroke-width="1" stroke-dasharray="6 4" opacity="${n2(op)}"/>`,
    ];
    const title = (block.content ?? '').trim();
    if (title) {
      parts.push(`<text x="${n2(x)}" y="${n2(y - 8)}" font-family="${esc(DEFAULT_FONT_STACK)}" font-size="12" fill="rgba(233,233,226,0.7)">${esc(title)}</text>`);
    }
    body.push(`<g>${parts.join('')}</g>`);
    grow(bounds, x, y, w, h);
    if (title) grow(bounds, x, y - 22, Math.max(40, title.length * 7), 22);
  };

  const drawMedia = (block: EditorBlock): void => {
    const { x, y, w, h } = rectOfShape(block);
    const op = block.canvasStyleExt?.opacity ?? 1;
    const uri = opts.resolveMedia?.(block) ?? null;
    if (uri && block.type === 'image') {
      body.push(`<g opacity="${n2(op)}"><image href="${esc(uri)}" x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" preserveAspectRatio="xMidYMid slice"/></g>`);
    } else {
      const label = block.type === 'video' ? 'Video' : 'Image';
      body.push(`<g opacity="${n2(op)}"><rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="10" fill="rgba(233,233,226,0.06)" stroke="rgba(233,233,226,0.2)" stroke-width="1"/>${svgTextLines(label, { x, y: y + h / 2 - 8, width: w }, 12, null, 'rgba(233,233,226,0.55)', 'middle')}</g>`);
    }
    grow(bounds, x, y, w, h);
  };

  let frameBox: { x: number; y: number; w: number; h: number } | null = null;
  for (const block of ordered) {
    if (isHidden(block)) continue;
    if (isBoundLabel(block)) continue; // drawn with its container
    if (isLinear(block)) drawLinear(block);
    else if (block.type === 'shape') drawShape(block);
    else if (block.type === 'text') drawText(block);
    else if (block.type === 'frame') {
      const r = rectOfShape(block);
      frameBox = frameBox
        ? { x: Math.min(frameBox.x, r.x), y: Math.min(frameBox.y, r.y), w: Math.max(frameBox.x + frameBox.w, r.x + r.w) - Math.min(frameBox.x, r.x), h: Math.max(frameBox.y + frameBox.h, r.y + r.h) - Math.min(frameBox.y, r.y) }
        : { x: r.x, y: r.y, w: r.w, h: r.h };
      if (opts.includeFrames) drawFrame(block);
    } else if (block.type === 'image' || block.type === 'video') drawMedia(block);
  }

  let vx: number, vy: number, vw: number, vh: number;
  if (frameBox) {
    // A frame IS the artboard: the export is exactly the frame (no padding), like Figma's frame export.
    vx = Math.round(frameBox.x);
    vy = Math.round(frameBox.y);
    vw = Math.max(1, Math.round(frameBox.w));
    vh = Math.max(1, Math.round(frameBox.h));
  } else if (bounds.minX === Infinity) {
    vx = 0; vy = 0; vw = 800; vh = 600;
  } else {
    vx = Math.floor(bounds.minX - padding);
    vy = Math.floor(bounds.minY - padding);
    vw = Math.max(1, Math.ceil(bounds.maxX + padding - vx));
    vh = Math.max(1, Math.ceil(bounds.maxY + padding - vy));
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">` +
    `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${esc(background)}"/>` +
    body.join('') +
    `</svg>`;
  return { svg, width: vw, height: vh, background };
}

/** Wrap an SVG in a bare HTML page for headless PNG/PDF renders. */
export function svgHtmlDocument(svg: string, width: number, height: number, background: string, forPdf = false): string {
  const pageCss = forPdf
    ? `@page { size: ${width}px ${height}px; margin: 0; } html, body { margin: 0; padding: 0; width: ${width}px; height: ${height}px; background: ${background}; overflow: hidden; }`
    : `html, body { margin: 0; padding: 0; background: ${background}; overflow: hidden; }`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${pageCss} svg { display: block; }</style></head><body>${svg}</body></html>`;
}
