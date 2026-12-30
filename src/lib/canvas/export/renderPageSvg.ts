/**
 * Board page → standalone SVG (S8.1 + polish). Pure: no DOM, no React, no fs — runs in route
 * handlers and tests. Mirrors the board's own renderer rules (geo shapes, sticky, icons,
 * arrows with bindings and waypoints, bound labels + contrast, gradients/shadows, links,
 * frames, text blocks) closely enough that an export reads like the board screenshot.
 */
import type { ArrowBinding, EditorBlock, CanvasStyleExt } from '@/data/store.types';
import type { CanvasBackground } from '@/lib/canvas/engine/records';
import { geoOverlayPaths, geoPathData, isGeoShapeKind } from '@/lib/canvas/geoShapes';
import { getCornerRadius } from '@/lib/geometry/outline';
import { roundedRectPath, type CornerRadii } from '@/lib/canvas/roundedRect';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { buildArrowPaths, computeRenderPoints } from '@/lib/geometry/arrowPath';
import { resolveArrowStroke, arrowDashArray, DEFAULT_ARROW_STROKE } from '@/lib/canvas/arrowDraw';
import { arrowheadStrokeWidth } from '@/lib/geometry/arrowheads';
import { exportFontCss } from '@/lib/canvas/textFonts';
import { effectiveLabelColor } from '@/lib/canvas/labelColor';
import { resolveBlockFontFamily, resolveCanvasStyle } from '@/lib/canvas/tokenBindings';
import { iconPaths } from '@/lib/canvas/icons';
import { gradientVector, shadowSpec } from '@/lib/canvas/effects';
import { DEFAULT_FONT_STACK, FALLBACK_TEXT, canvasBackgroundCss, linearStroke, resolveCanvasColor } from './tokens';
import {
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
const fontStack = (family?: string | null) => exportFontCss(family);
const linkOf = (b: EditorBlock): string | undefined => b.link || b.canvasStyleExt?.link || undefined;

/** rgba()/hex → { color: '#rrggbb', opacity } for SVG flood-color/flood-opacity. */
function splitColor(input: string): { color: string; opacity: number } {
  const m = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*(?:,\s*([0-9.]+)\s*)?\)$/i.exec(input.trim());
  if (m) {
    const hex = '#' + [m[1], m[2], m[3]].map((v) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, '0')).join('');
    return { color: hex, opacity: m[4] !== undefined ? Number(m[4]) : 1 };
  }
  return { color: input, opacity: 1 };
}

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

interface TextOpts {
  fontSize: number;
  family?: string | null;
  color: string;
  anchor: 'start' | 'middle' | 'end';
  fontWeight?: number;
  letterSpacing?: number;
  filterId?: string;
  href?: string;
}

function svgTextLines(text: string, box: { x: number; y: number; width: number }, o: TextOpts, explicitAlignX?: number): string {
  const lines = text.split('\n');
  const lh = o.fontSize * TEXT_LINE_HEIGHT;
  const x = explicitAlignX ?? (o.anchor === 'start' ? box.x : o.anchor === 'middle' ? box.x + box.width / 2 : box.x + box.width);
  const attrs = [
    `font-family="${esc(fontStack(o.family))}"`,
    `font-size="${n2(o.fontSize)}"`,
    `fill="${esc(o.color)}"`,
    `text-anchor="${o.anchor}"`,
    o.fontWeight ? `font-weight="${o.fontWeight}"` : '',
    o.letterSpacing ? `letter-spacing="${n2(o.letterSpacing)}"` : '',
    o.filterId ? `filter="url(#${o.filterId})"` : '',
    'xml:space="preserve"',
  ].filter(Boolean).join(' ');
  const body = lines
    .map((line, i) => {
      const y = box.y + i * lh + o.fontSize * 0.95;
      return `<text x="${n2(x)}" y="${n2(y)}" ${attrs}>${esc(line || ' ')}</text>`;
    })
    .join('');
  return o.href ? `<a href="${esc(o.href)}" target="_blank" rel="noopener noreferrer">${body}</a>` : body;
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
  const family = resolveBlockFontFamily(block);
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

  // Arrow-label chips and label backings sit on the PAGE colour, not the canvas colour: find the
  // first opaque un-stroked rect in z-order (the page background), else fall back to the canvas bg.
  let pageBg: string | null = null;
  for (const b of ordered) {
    if (b.type !== 'shape' || isLinear(b) || isHidden(b)) continue;
    const st = resolveCanvasStyle(b.canvasStyleExt);
    if (st.gradient) continue;
    const kind = b.shapeKind ?? 'rect';
    if (kind !== 'rect' && kind !== 'sticky') continue;
    if (!st.fill || st.fill === 'transparent' || (st.fillOpacity ?? 0.15) < 0.9) continue;
    const w = b.width ?? 0, h = b.height ?? 0;
    if (w < 100 || h < 100) continue;
    pageBg = resolveCanvasColor(st.fill) ?? st.fill;
    break;
  }
  const chipBg = pageBg ?? background;

  const getRect = (id: string) => {
    const b = byId.get(id);
    return b ? { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 0, height: b.height ?? 0 } : null;
  };

  const labelsByContainer = new Map<string, EditorBlock>();
  for (const b of blocks) if (isBoundLabel(b) && b.containerId) labelsByContainer.set(b.containerId, b);

  const defs: string[] = [];
  const ensureGradient = (id: string, g: NonNullable<CanvasStyleExt['gradient']>): string => {
    const key = `g-${id}`;
    const v = gradientVector(g.angle ?? 135);
    defs.push(`<linearGradient id="${key}" x1="${v.x1}" y1="${v.y1}" x2="${v.x2}" y2="${v.y2}"><stop offset="0%" stop-color="${esc(resolveCanvasColor(g.from) ?? g.from)}"/><stop offset="100%" stop-color="${esc(resolveCanvasColor(g.to) ?? g.to)}"/></linearGradient>`);
    return `url(#${key})`;
  };
  const ensureShadow = (id: string, style: CanvasStyleExt): string | null => {
    const s = shadowSpec(style.shadow);
    if (!s) return null;
    const key = `sh-${id}`;
    const { color, opacity } = splitColor(resolveCanvasColor(s.color) ?? s.color);
    defs.push(`<filter id="${key}" x="-40%" y="-40%" width="180%" height="180%" color-interpolation-filters="sRGB"><feDropShadow dx="${n2(s.x)}" dy="${n2(s.y)}" stdDeviation="${n2(Math.max(0, s.blur / 2))}" flood-color="${esc(color)}" flood-opacity="${n2(opacity)}"/></filter>`);
    return key;
  };

  const bounds = emptyBounds();
  const body: string[] = [];

  const drawShapeLabel = (container: EditorBlock, label: EditorBlock, out: string[]): void => {
    const style = resolveCanvasStyle(container.canvasStyleExt);
    const labelStyle = resolveCanvasStyle(label.canvasStyleExt, { text: true });
    const labelFamily = resolveBlockFontFamily(label);
    const fontSize = label.fontSize ?? 20;
    const layout = layoutLabelInShapePure(container, fontSize, label.content ?? '', {
      fontFamily: labelFamily,
      verticalAlign: label.verticalAlign,
      align: label.textAlign,
    });
    const color = resolveCanvasColor(effectiveLabelColor(labelStyle.stroke, style.fill, style.fillOpacity)) ?? FALLBACK_TEXT;
    out.push(svgTextLines(layout.wrapped, { x: layout.x, y: layout.y, width: layout.width }, {
      fontSize, family: labelFamily, color, anchor: 'middle',
      fontWeight: label.fontWeight, letterSpacing: label.letterSpacing,
      href: label.link || undefined,
    }));
    grow(bounds, layout.x, layout.y, layout.width, layout.height);
  };

  const drawIcon = (block: EditorBlock, style: CanvasStyleExt, x: number, y: number, w: number, h: number, opacity: number, filterAttr: string): void => {
    const size = Math.min(w, h);
    const ox = x + (w - size) / 2;
    const oy = y + (h - size) / 2;
    const scale = size / 24;
    const stroke = resolveCanvasColor(style.stroke && style.stroke !== 'transparent' ? style.stroke : '#eeeee8') ?? '#eeeee8';
    const paths = iconPaths(style.icon).map((d) => `<path d="${d}"/>`).join('');
    body.push(`<g opacity="${n2(opacity)}"${filterAttr}><g transform="translate(${n2(ox)} ${n2(oy)}) scale(${n2(scale)})" fill="none" stroke="${esc(stroke)}" stroke-width="${n2(style.strokeWidth ?? 2)}" stroke-linecap="round" stroke-linejoin="round">${paths}</g></g>`);
    grow(bounds, x, y, w, h);
  };

  const drawShape = (block: EditorBlock): void => {
    const style: CanvasStyleExt = resolveCanvasStyle(block.canvasStyleExt);
    const kind = block.shapeKind ?? 'rect';
    const { x, y, w, h } = rectOfShape(block);
    const sw = style.strokeWidth ?? 1.5;
    const opacity = style.opacity ?? 1;
    const shadowId = ensureShadow(block.id, style);
    const filterAttr = shadowId ? ` filter="url(#${shadowId})"` : '';

    if (kind === 'icon') {
      drawIcon(block, style, x, y, w, h, opacity, filterAttr);
      return;
    }

    const r = style.cornerRadius != null ? Math.max(0, Math.min(style.cornerRadius, Math.min(w, h) / 2)) : getCornerRadius(style.roundCorners, w, h);
    const strokeRaw = style.stroke && style.stroke !== 'transparent' ? style.stroke : 'rgba(233,233,226,0.35)';
    const stroke = resolveCanvasColor(strokeRaw) ?? strokeRaw;
    const useGradient = !!(style.gradient?.from && style.gradient?.to);
    const gradientUrl = useGradient ? ensureGradient(block.id, style.gradient!) : null;
    const fillRaw = style.fill ?? 'transparent';
    const fill = useGradient ? gradientUrl! : fillRaw === 'transparent' || fillRaw === 'none' ? 'none' : (resolveCanvasColor(fillRaw) ?? fillRaw);
    const fillOpacity = useGradient ? 1 : fill === 'none' ? 0 : style.fillOpacity ?? 0.15;
    const dash = style.strokeStyle === 'dashed' ? '8 4' : style.strokeStyle === 'dotted' ? '2 4' : undefined;
    const common = `fill="${esc(fill)}" fill-opacity="${n2(fillOpacity)}" stroke="${esc(stroke)}" stroke-width="${n2(sw)}" stroke-opacity="${n2(style.strokeOpacity ?? 1)}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" stroke-linecap="round" opacity="${n2(opacity)}"${filterAttr}`;

    const parts: string[] = [];
    // S1 / schema v3: inside stroke = fill shape + stroke-only shape inset by sw/2 (keeps hairlines crisp).
    const insideStroke = style.strokeAlign === 'inside' && sw > 0;
    const fillOnly = `fill="${esc(fill)}" fill-opacity="${n2(fillOpacity)}" opacity="${n2(opacity)}"${filterAttr}`;
    const strokeAttrs = `fill="none" stroke="${esc(stroke)}" stroke-width="${n2(sw)}" stroke-opacity="${n2(style.strokeOpacity ?? 1)}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" stroke-linecap="round" opacity="${n2(opacity)}"`;
    if (kind === 'rect' && style.cornerRadii) {
      if (insideStroke) {
        const inset: CornerRadii = [
          Math.max(0, style.cornerRadii[0] - sw / 2),
          Math.max(0, style.cornerRadii[1] - sw / 2),
          Math.max(0, style.cornerRadii[2] - sw / 2),
          Math.max(0, style.cornerRadii[3] - sw / 2),
        ];
        parts.push(`<path d="${roundedRectPath(x, y, w, h, style.cornerRadii)}" ${fillOnly}/>`);
        parts.push(`<path d="${roundedRectPath(x + sw / 2, y + sw / 2, Math.max(0, w - sw), Math.max(0, h - sw), inset)}" ${strokeAttrs}/>`);
      } else {
        parts.push(`<path d="${roundedRectPath(x, y, w, h, style.cornerRadii)}" ${common}/>`);
      }
    } else if (kind === 'rect' && insideStroke) {
      parts.push(`<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${n2(r)}" ry="${n2(r)}" ${fillOnly}/>`);
      const ir = Math.max(0, r - sw / 2);
      parts.push(`<rect x="${n2(x + sw / 2)}" y="${n2(y + sw / 2)}" width="${n2(Math.max(0, w - sw))}" height="${n2(Math.max(0, h - sw))}" rx="${n2(ir)}" ry="${n2(ir)}" ${strokeAttrs}/>`);
    } else if (kind === 'rect') {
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
      const tmp: string[] = [];
      drawShapeLabel(block, label, tmp);
      inner += tmp.join('');
    }
    const tf = rotationTransform(block, x + w / 2, y + h / 2);
    const link = linkOf(block);
    const group = `<g${tf ? ` transform="${tf}"` : ''}>${inner}</g>`;
    body.push(link && kind !== 'freedraw' ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${group}</a>` : group);
    grow(bounds, x - sw, y - sw, w + sw * 2, h + sw * 2);
  };

  const drawLinear = (block: EditorBlock): void => {
    const style: CanvasStyleExt = resolveCanvasStyle(block.canvasStyleExt);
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
    const shadowId = ensureShadow(block.id, style);
    const filterAttr = shadowId ? ` filter="url(#${shadowId})"` : '';
    const parts: string[] = [];
    parts.push(`<path d="${paths.line}" fill="none" stroke="${esc(stroke)}" stroke-width="${n2(sw)}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round" stroke-linejoin="round" opacity="${n2(op)}"${filterAttr}/>`);
    const hsw = arrowheadStrokeWidth(sw);
    for (const head of [paths.startHead, paths.endHead]) {
      if (!head) continue;
      parts.push(`<path d="${head.d}" fill="${head.fill === 'stroke' ? esc(stroke) : 'none'}" stroke="${esc(stroke)}" stroke-width="${n2(hsw)}" stroke-linejoin="round" stroke-linecap="round" opacity="${n2(op)}"${filterAttr}/>`);
    }
    const label = labelsByContainer.get(block.id);
    if (label && (label.content ?? '').trim()) {
      const fontSize = label.fontSize ?? 16;
      const layout = layoutLabelOnPathPure(renderPts, fontSize, label.content ?? '', label.fontFamily);
      const color = resolveCanvasColor(label.canvasStyleExt?.stroke) ?? FALLBACK_TEXT;
      parts.push(`<rect x="${n2(layout.x - 6)}" y="${n2(layout.y - 3)}" width="${n2(layout.width + 12)}" height="${n2(layout.height + 6)}" rx="4" fill="${esc(chipBg)}"/>`);
      parts.push(svgTextLines(layout.wrapped, { x: layout.x, y: layout.y, width: layout.width }, {
        fontSize, family: label.fontFamily, color, anchor: 'middle', fontWeight: label.fontWeight, letterSpacing: label.letterSpacing,
      }));
      grow(bounds, layout.x, layout.y, layout.width, layout.height);
    }
    body.push(`<g>${parts.join('')}</g>`);
    growPts(bounds, renderPts, sw * 3 + 6);
  };

  const drawText = (block: EditorBlock): void => {
    const style: CanvasStyleExt = resolveCanvasStyle(block.canvasStyleExt, { text: true });
    const color = resolveCanvasColor(style.stroke) ?? FALLBACK_TEXT;
    const layout = freeTextLayout(block);
    const align = block.textAlign ?? 'left';
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
    const shadowId = ensureShadow(block.id, style);
    const parts = [svgTextLines(layout.wrapped, layout, {
      fontSize: layout.fontSize, family: resolveBlockFontFamily(block), color, anchor,
      fontWeight: block.fontWeight, letterSpacing: block.letterSpacing,
      filterId: shadowId ?? undefined, href: block.link || undefined,
    })];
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
    const shadowId = ensureShadow(block.id, resolveCanvasStyle(block.canvasStyleExt, { text: block.type === 'text' }));
    const filterAttr = shadowId ? ` filter="url(#${shadowId})"` : '';
    const link = linkOf(block);
    const img = uri && block.type === 'image'
      ? `<g opacity="${n2(op)}"${filterAttr}><image href="${esc(uri)}" x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" preserveAspectRatio="xMidYMid slice"/></g>`
      : `<g opacity="${n2(op)}"${filterAttr}><rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="10" fill="rgba(233,233,226,0.06)" stroke="rgba(233,233,226,0.2)" stroke-width="1"/>${svgTextLines(block.type === 'video' ? 'Video' : 'Image', { x, y: y + h / 2 - 8, width: w }, { fontSize: 12, color: 'rgba(233,233,226,0.55)', anchor: 'middle' })}</g>`;
    body.push(link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${img}</a>` : img);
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
    (defs.length ? `<defs>${defs.join('')}</defs>` : '') +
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
