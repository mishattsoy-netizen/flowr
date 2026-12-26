import type { CanvasStyleExt, GeoShapeKind, ShapeKind } from '@/data/store.types';
import { getDiamondSvgPath } from '@/lib/geometry/outline';

/**
 * Geo shape set (whiteboard S3): the full picker list, SVG path generators and defaults.
 * Pure module (no React) — used by the canvas shape renderer, the draw preview, the
 * toolbar shape picker, the contextual style bar's shape-type menu and the layer icons.
 */

export interface GeoShapeMeta {
  id: GeoShapeKind;
  label: string;
  /** Keyboard shortcut — only the original three have one. */
  shortcut?: string;
}

export const GEO_SHAPES: GeoShapeMeta[] = [
  { id: 'rect', label: 'Rectangle', shortcut: 'R' },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O' },
  { id: 'diamond', label: 'Diamond', shortcut: 'D' },
  { id: 'pill', label: 'Pill' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'pentagon', label: 'Pentagon' },
  { id: 'hexagon', label: 'Hexagon' },
  { id: 'octagon', label: 'Octagon' },
  { id: 'star', label: 'Star' },
  { id: 'parallelogram', label: 'Parallelogram' },
  { id: 'trapezoid', label: 'Trapezoid' },
  { id: 'cylinder', label: 'Cylinder' },
  { id: 'document', label: 'Document' },
  { id: 'bubble', label: 'Speech bubble' },
  { id: 'cloud', label: 'Cloud' },
  { id: 'heart', label: 'Heart' },
  { id: 'block-arrow', label: 'Block arrow' },
  { id: 'x-box', label: 'X box' },
  { id: 'check-box', label: 'Check box' },
];

const GEO_META = new Map<string, GeoShapeMeta>(GEO_SHAPES.map((g) => [g.id, g]));

export function isGeoShapeKind(v: string | null | undefined): v is GeoShapeKind {
  return !!v && GEO_META.has(v);
}

export function geoLabel(kind: ShapeKind | string | undefined): string {
  if (kind === 'sticky') return 'Sticky note';
  if (kind === 'line') return 'Line';
  if (kind === 'arrow') return 'Arrow';
  if (kind === 'freedraw') return 'Drawing';
  if (kind === 'frame') return 'Section';
  if (kind === 'text') return 'Text';
  if (kind === 'image') return 'Image';
  if (kind === 'video') return 'Video';
  return GEO_META.get(kind ?? '')?.label ?? 'Shape';
}

/** Default size for click-to-create (no drag). */
export const GEO_DEFAULT_SIZE: Record<GeoShapeKind, { w: number; h: number }> = {
  rect: { w: 160, h: 100 },
  ellipse: { w: 120, h: 120 },
  diamond: { w: 140, h: 120 },
  pill: { w: 170, h: 80 },
  triangle: { w: 130, h: 110 },
  pentagon: { w: 130, h: 120 },
  hexagon: { w: 150, h: 110 },
  octagon: { w: 120, h: 120 },
  star: { w: 120, h: 120 },
  parallelogram: { w: 170, h: 100 },
  trapezoid: { w: 170, h: 100 },
  cylinder: { w: 110, h: 140 },
  document: { w: 120, h: 140 },
  bubble: { w: 170, h: 120 },
  cloud: { w: 170, h: 110 },
  heart: { w: 120, h: 110 },
  'block-arrow': { w: 170, h: 90 },
  'x-box': { w: 120, h: 100 },
  'check-box': { w: 120, h: 100 },
};

export const STICKY_DEFAULT_SIZE = { w: 180, h: 120 };

/** Default look of a new sticky note (soft amber card, dark-aware via fill opacity). */
export const STICKY_STYLE: CanvasStyleExt = {
  fill: '#D9A441',
  fillOpacity: 0.3,
  stroke: '#D9A441',
  strokeOpacity: 0.75,
  strokeWidth: 1.5,
  strokeStyle: 'solid',
  opacity: 1,
  locked: false,
  roundCorners: true,
};

export const STICKY_FONT_SIZE = 18;

function pts(list: [number, number][], x: number, y: number, w: number, h: number): string {
  return list.map(([ux, uy], i) => `${i === 0 ? 'M' : 'L'}${(x + ux * w).toFixed(2)},${(y + uy * h).toFixed(2)}`).join(' ') + ' Z';
}

function polygon(n: number, x: number, y: number, w: number, h: number, startDeg = -90): string {
  const cx = x + w / 2, cy = y + h / 2;
  const list: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = ((startDeg + (360 / n) * i) * Math.PI) / 180;
    list.push([Math.cos(a), Math.sin(a)]);
  }
  return list
    .map(([ux, uy], i) => `${i === 0 ? 'M' : 'L'}${(cx + (ux * w) / 2).toFixed(2)},${(cy + (uy * h) / 2).toFixed(2)}`)
    .join(' ') + ' Z';
}

function starPath(x: number, y: number, w: number, h: number): string {
  const cx = x + w / 2, cy = y + h / 2;
  const inner = 0.4;
  const out: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = ((-90 + 36 * i) * Math.PI) / 180;
    const r = i % 2 === 0 ? 1 : inner;
    const px = cx + (Math.cos(a) * w * r) / 2;
    const py = cy + (Math.sin(a) * h * r) / 2;
    out.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(2)},${py.toFixed(2)}`);
  }
  return out.join(' ') + ' Z';
}

function cylinderPath(x: number, y: number, w: number, h: number): string {
  const rx = w / 2;
  const ry = Math.min(h * 0.16, w * 0.22);
  return [
    `M ${x.toFixed(2)},${(y + ry).toFixed(2)}`,
    `A ${rx.toFixed(2)},${ry.toFixed(2)} 0 0 1 ${(x + w).toFixed(2)},${(y + ry).toFixed(2)}`,
    `L ${(x + w).toFixed(2)},${(y + h - ry).toFixed(2)}`,
    `A ${rx.toFixed(2)},${ry.toFixed(2)} 0 0 1 ${x.toFixed(2)},${(y + h - ry).toFixed(2)}`,
    'Z',
  ].join(' ');
}

function documentPath(x: number, y: number, w: number, h: number): string {
  const a = Math.min(h * 0.1, 14);
  const x2 = x + w, y2 = y + h;
  return [
    `M ${x.toFixed(2)},${y.toFixed(2)}`,
    `H ${x2.toFixed(2)}`,
    `V ${(y2 - a).toFixed(2)}`,
    `C ${(x + w * 0.75).toFixed(2)},${y2.toFixed(2)} ${(x + w * 0.28).toFixed(2)},${(y2 - a * 2.2).toFixed(2)} ${x.toFixed(2)},${(y2 - a * 0.4).toFixed(2)}`,
    'Z',
  ].join(' ');
}

function bubblePath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(14, w * 0.14, h * 0.14);
  const tail = Math.min(20, h * 0.24);
  const bodyY = y + h - tail;
  return [
    `M ${(x + r).toFixed(2)},${y.toFixed(2)}`,
    `H ${(x + w - r).toFixed(2)}`,
    `Q ${(x + w).toFixed(2)},${y.toFixed(2)} ${(x + w).toFixed(2)},${(y + r).toFixed(2)}`,
    `V ${(bodyY - r).toFixed(2)}`,
    `Q ${(x + w).toFixed(2)},${bodyY.toFixed(2)} ${(x + w - r).toFixed(2)},${bodyY.toFixed(2)}`,
    `H ${(x + w * 0.34).toFixed(2)}`,
    `L ${(x + w * 0.14).toFixed(2)},${(y + h).toFixed(2)}`,
    `L ${(x + w * 0.2).toFixed(2)},${bodyY.toFixed(2)}`,
    `H ${(x + r).toFixed(2)}`,
    `Q ${x.toFixed(2)},${bodyY.toFixed(2)} ${x.toFixed(2)},${(bodyY - r).toFixed(2)}`,
    `V ${(y + r).toFixed(2)}`,
    `Q ${x.toFixed(2)},${y.toFixed(2)} ${(x + r).toFixed(2)},${y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function cloudPath(x: number, y: number, w: number, h: number): string {
  const cx = x + w / 2, cy = y + h / 2;
  const rx = w / 2, ry = h / 2;
  const bumps = 7;
  const at = (deg: number, scale: number): string => {
    const a = (deg * Math.PI) / 180;
    return `${(cx + Math.cos(a) * rx * scale).toFixed(2)},${(cy + Math.sin(a) * ry * scale).toFixed(2)}`;
  };
  const parts: string[] = [`M ${at(-90, 0.8)}`];
  for (let i = 0; i < bumps; i++) {
    const a0 = -90 + (360 / bumps) * i;
    const a1 = a0 + 360 / bumps;
    parts.push(`C ${at(a0 + (a1 - a0) * 0.28, 1.0)} ${at(a0 + (a1 - a0) * 0.72, 1.0)} ${at(a1, 0.8)}`);
  }
  return parts.join(' ') + ' Z';
}

function heartPath(x: number, y: number, w: number, h: number): string {
  const u = (ux: number, uy: number) => `${(x + ux * w).toFixed(2)},${(y + uy * h).toFixed(2)}`;
  return [
    `M ${u(0.5, 0.95)}`,
    `C ${u(0.2, 0.72)} ${u(0, 0.52)} ${u(0, 0.32)}`,
    `C ${u(0, 0.12)} ${u(0.18, 0)} ${u(0.32, 0)}`,
    `C ${u(0.42, 0)} ${u(0.48, 0.06)} ${u(0.5, 0.15)}`,
    `C ${u(0.52, 0.06)} ${u(0.58, 0)} ${u(0.68, 0)}`,
    `C ${u(0.82, 0)} ${u(1, 0.12)} ${u(1, 0.32)}`,
    `C ${u(1, 0.52)} ${u(0.8, 0.72)} ${u(0.5, 0.95)}`,
    'Z',
  ].join(' ');
}

function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const x2 = x + w, y2 = y + h;
  if (rr === 0) return `M ${x.toFixed(2)},${y.toFixed(2)} H ${x2.toFixed(2)} V ${y2.toFixed(2)} H ${x.toFixed(2)} Z`;
  return [
    `M ${(x + rr).toFixed(2)},${y.toFixed(2)}`,
    `H ${(x2 - rr).toFixed(2)}`,
    `Q ${x2.toFixed(2)},${y.toFixed(2)} ${x2.toFixed(2)},${(y + rr).toFixed(2)}`,
    `V ${(y2 - rr).toFixed(2)}`,
    `Q ${x2.toFixed(2)},${y2.toFixed(2)} ${(x2 - rr).toFixed(2)},${y2.toFixed(2)}`,
    `H ${(x + rr).toFixed(2)}`,
    `Q ${x.toFixed(2)},${y2.toFixed(2)} ${x.toFixed(2)},${(y2 - rr).toFixed(2)}`,
    `V ${(y + rr).toFixed(2)}`,
    `Q ${x.toFixed(2)},${y.toFixed(2)} ${(x + rr).toFixed(2)},${y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/**
 * SVG path `d` for every geo kind (and sticky). `rect` and `ellipse` are drawn as native
 * <rect>/<ellipse> elements by the renderer, but this still returns an equivalent path for
 * icons and previews. Never returns null: unknown kinds fall back to a rounded rect.
 */
export function geoPathData(kind: string, x: number, y: number, w: number, h: number, cornerRadius = 0): string {
  const r = Math.max(0, Math.min(cornerRadius, w / 2, h / 2));
  switch (kind) {
    case 'ellipse': {
      const rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry;
      return `M ${x.toFixed(2)},${cy.toFixed(2)} A ${rx.toFixed(2)},${ry.toFixed(2)} 0 1 0 ${(x + w).toFixed(2)},${cy.toFixed(2)} A ${rx.toFixed(2)},${ry.toFixed(2)} 0 1 0 ${x.toFixed(2)},${cy.toFixed(2)} Z`;
    }
    case 'diamond':
      return getDiamondSvgPath(x, y, w, h, r);
    case 'pill':
    case 'sticky':
      return roundedRectPath(x, y, w, h, kind === 'sticky' ? Math.min(12, w * 0.12) : Math.min(w, h) / 2);
    case 'triangle':
      return pts([[0.5, 0], [1, 1], [0, 1]], x, y, w, h);
    case 'pentagon':
      return polygon(5, x, y, w, h);
    case 'hexagon':
      return pts([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]], x, y, w, h);
    case 'octagon': {
      const k = 0.293;
      return pts([[k, 0], [1 - k, 0], [1, k], [1, 1 - k], [1 - k, 1], [k, 1], [0, 1 - k], [0, k]], x, y, w, h);
    }
    case 'star':
      return starPath(x, y, w, h);
    case 'parallelogram':
      return pts([[0.22, 0], [1, 0], [0.78, 1], [0, 1]], x, y, w, h);
    case 'trapezoid':
      return pts([[0.2, 0], [0.8, 0], [1, 1], [0, 1]], x, y, w, h);
    case 'cylinder':
      return cylinderPath(x, y, w, h);
    case 'document':
      return documentPath(x, y, w, h);
    case 'bubble':
      return bubblePath(x, y, w, h);
    case 'cloud':
      return cloudPath(x, y, w, h);
    case 'heart':
      return heartPath(x, y, w, h);
    case 'block-arrow':
      return pts([[0, 0.24], [0.62, 0.24], [0.62, 0], [1, 0.5], [0.62, 1], [0.62, 0.76], [0, 0.76]], x, y, w, h);
    case 'x-box':
    case 'check-box':
    case 'rect':
    default:
      return roundedRectPath(x, y, w, h, r);
  }
}

/** Extra stroke-only lines drawn on top of the fill path (x-box diagonals, check mark, cylinder lip). */
export function geoOverlayPaths(kind: string, x: number, y: number, w: number, h: number): string[] {
  if (kind === 'x-box') {
    return [
      `M ${x.toFixed(2)},${y.toFixed(2)} L ${(x + w).toFixed(2)},${(y + h).toFixed(2)}`,
      `M ${(x + w).toFixed(2)},${y.toFixed(2)} L ${x.toFixed(2)},${(y + h).toFixed(2)}`,
    ];
  }
  if (kind === 'check-box') {
    return [
      `M ${(x + 0.24 * w).toFixed(2)},${(y + 0.52 * h).toFixed(2)} L ${(x + 0.44 * w).toFixed(2)},${(y + 0.72 * h).toFixed(2)} L ${(x + 0.78 * w).toFixed(2)},${(y + 0.28 * h).toFixed(2)}`,
    ];
  }
  if (kind === 'cylinder') {
    const rx = w / 2;
    const ry = Math.min(h * 0.16, w * 0.22);
    return [`M ${x.toFixed(2)},${(y + ry).toFixed(2)} A ${rx.toFixed(2)},${ry.toFixed(2)} 0 0 0 ${(x + w).toFixed(2)},${(y + ry).toFixed(2)}`];
  }
  return [];
}

/** Kinds drawn as fully-rounded cards (no corner styling): pill + sticky. */
export function isCardKind(kind: string | undefined): boolean {
  return kind === 'pill' || kind === 'sticky';
}
