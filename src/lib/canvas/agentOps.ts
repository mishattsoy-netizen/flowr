/**
 * Design-page agent operations (whiteboard S8.2). Pure functions over plain v2 page records
 * (`{id, name, shapes, bindings}` — the shape objects the canvas file stores, no `canvasId`).
 * The agent tools in `src/lib/agent/tools/canvas.ts` load a canvas through the vault repo,
 * run one of these ops on the active page, and write the pages back with `repo.updateCanvas`.
 */
import type { ArrowheadType, ArrowBinding, CanvasStyleExt, EditorBlock } from '@/data/store.types';
import { GEO_DEFAULT_SIZE, STICKY_FONT_SIZE, STICKY_STYLE, isGeoShapeKind } from '@/lib/canvas/geoShapes';
import { labelColorForFill } from '@/lib/canvas/labelColor';
import { estimateTextSize, wrapTextPure } from '@/lib/canvas/export/pureText';
import { CANVAS_ICON_NAMES, isCanvasIcon } from '@/lib/canvas/icons';

export interface AgentBinding {
  id: string;
  shapeId: string;
  end: 'start' | 'end';
  targetId: string;
  focus?: number;
  gap?: number;
  fixedPoint?: [number, number];
  side?: 'top' | 'right' | 'bottom' | 'left';
}

export interface AgentPage {
  id: string;
  name: string;
  shapes: EditorBlock[];
  bindings: AgentBinding[];
}

export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface ShapeInput {
  /** Local key used to reference this shape inside the same add_shapes call (for groups / arrows). */
  key?: string;
  type?: 'shape' | 'text' | 'frame';
  /** Geo kind (rect, ellipse, diamond, …), 'sticky', 'arrow', 'line', 'freedraw'. Ignored for text/frame. */
  kind?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  /** Text for a text block; for a shape it becomes the bound label, for a frame its title. */
  text?: string;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeOpacity?: number;
  strokeWidth?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  opacity?: number;
  rotation?: number;
  roundCorners?: boolean;
  cornerRadius?: number;
  locked?: boolean;
  fontSize?: number;
  fontFamily?: 'sans' | 'serif' | 'mono';
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  /** Colour of the text (text blocks / labels). Defaults: light text, or dark on a light fill. */
  textColor?: string;
  /** arrow / line / freedraw: absolute canvas coords. Two points for a straight arrow, more for a stroke. */
  points?: [number, number][];
  pathMode?: 'elbow' | 'curved';
  startArrowhead?: ArrowheadType;
  endArrowhead?: ArrowheadType;
  /** Linear gradient fill (from → to, angle in deg; default 135). Overrides fill. */
  gradient?: { from: string; to: string; angle?: number };
  /** Soft drop shadow: true or {x?, y?, blur?, color?}. */
  shadow?: boolean | { x?: number; y?: number; blur?: number; color?: string };
  /** Clickable URL — board: ctrl/cmd-click; SVG/PDF exports emit a real link. */
  link?: string;
  /** Icon name when kind === 'icon' (check, x, plus, arrow-right, search, menu, user, mail, calendar, clock, map-pin, bell, home, heart, star, play, download, link, bag, message, edit, trash, image, sparkle, …). */
  icon?: string;
  fontWeight?: number;
  letterSpacing?: number;
  /** Override the automatic "width given → fixed-width text box" rule. */
  fixedWidth?: boolean;
  /** Group key shared by entries of the same add_shapes call — they get one fresh groupId. */
  group?: string;
  /** Explicit paint order (higher = in front). Defaults to after everything on the page. */
  z?: number;
}

export interface ShapeHitResult {
  id: string;
  key?: string;
  type: string;
  kind?: string;
  text?: string;
  labelId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

let idCounter = 0;
export function agentId(prefix = 's'): string {
  idCounter = (idCounter + 1) % 46656;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36).padStart(3, '0')}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
}

const num = (v: unknown, fb: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fb);

export function nextZ(page: AgentPage): number {
  return page.shapes.reduce((m, s) => Math.max(m, s.zIndex ?? 0), 0) + 1;
}

export function boundLabelOf(page: AgentPage, containerId: string): EditorBlock | undefined {
  return page.shapes.find((s) => s.type === 'text' && s.containerId === containerId);
}

/** Add one entry to a page (pure: returns the blocks added + key→id mapping). */
export function buildShapeEntry(page: AgentPage, input: ShapeInput, opts: { id?: string; groupId?: string; zIndex: number }): { blocks: EditorBlock[]; hit: ShapeHitResult } {
  const id = opts.id ?? agentId('s');
  const declaredType = input.type ?? (input.kind === 'text' ? 'text' : input.kind === 'frame' ? 'frame' : 'shape');
  const z = typeof input.z === 'number' ? input.z : opts.zIndex;

  if (declaredType === 'text') {
    const fontSize = num(input.fontSize, 20);
    const family = input.fontFamily;
    const text = input.text ?? '';
    const est = estimateTextSize(text, fontSize, family);
    const width = num(input.width, Math.max(20, Math.ceil(est.width)));
    const height = num(input.height, typeof input.width === 'number' ? Math.max(26, Math.ceil(estimateTextSize(wrapTextPure(text, fontSize, width, family), fontSize, family).height)) : Math.max(26, Math.ceil(est.height)));
    const block: EditorBlock = {
      id, type: 'text', content: text, x: input.x, y: input.y, width, height,
      // A text block given a width is a fixed-width box: it wraps instead of running off.
      ...(typeof input.width === 'number' ? { fixedWidth: true } : {}),
      fontSize, ...(family ? { fontFamily: family } : {}),
      textAlign: input.textAlign ?? 'left',
      ...(input.verticalAlign ? { verticalAlign: input.verticalAlign } : {}),
      ...(input.fontWeight ? { fontWeight: input.fontWeight } : {}),
      ...(input.letterSpacing ? { letterSpacing: input.letterSpacing } : {}),
      ...(input.link ? { link: input.link } : {}),
      zIndex: z,
      ...(opts.groupId ? { groupId: opts.groupId } : {}),
      canvasStyleExt: {
        stroke: input.textColor ?? input.stroke ?? 'var(--bone-90)',
        opacity: num(input.opacity, 1),
        ...(input.rotation ? { rotation: input.rotation } : {}),
        ...(input.locked ? { locked: true } : {}),
        ...(input.shadow ? { shadow: input.shadow } : {}),
      },
    } as EditorBlock;
    return { blocks: [block], hit: { id, key: input.key, type: 'text', text, x: input.x, y: input.y, width, height } };
  }

  if (declaredType === 'frame') {
    const width = num(input.width, 1440);
    const height = num(input.height, 900);
    const block: EditorBlock = {
      id, type: 'frame', content: input.text ?? '', x: input.x, y: input.y, width, height,
      zIndex: typeof input.z === 'number' ? input.z : Math.min(z, 1),
      canvasStyleExt: { opacity: num(input.opacity, 1) },
    } as EditorBlock;
    return { blocks: [block], hit: { id, key: input.key, type: 'frame', text: input.text, x: input.x, y: input.y, width, height } };
  }

  let kind = input.kind ?? 'rect';
  let width = input.width;
  let height = input.height;
  let points = input.points;
  const linear = kind === 'arrow' || kind === 'line' || kind === 'freedraw';

  if (linear) {
    if (!points || points.length < 2) {
      // Sensible fallback: horizontal arrow from (x,y) across `width` (default 200).
      const w = num(width, 200);
      points = [[input.x, input.y], [input.x + w, input.y]];
    }
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    width = Math.max(...xs) - Math.min(...xs);
    height = Math.max(...ys) - Math.min(...ys);
  } else if (kind === 'sticky') {
    width = num(width, 180);
    height = num(height, 120);
  } else if (kind === 'icon') {
    if (!isCanvasIcon(input.icon)) throw new Error(`icon name required for kind "icon" — one of: ${CANVAS_ICON_NAMES.join(', ')}.`);
    width = num(width, 32);
    height = num(height, 32);
  } else {
    if (!isGeoShapeKind(kind)) kind = 'rect';
    const def = GEO_DEFAULT_SIZE[kind as keyof typeof GEO_DEFAULT_SIZE] ?? { w: 120, h: 80 };
    width = num(width, def.w);
    height = num(height, def.h);
  }
  const w = width ?? 120;
  const h = height ?? 80;

  const baseStyle: CanvasStyleExt = kind === 'sticky'
    ? { ...STICKY_STYLE, ...(input.fill ? { fill: input.fill } : {}), ...(input.fillOpacity != null ? { fillOpacity: input.fillOpacity } : {}), ...(input.stroke ? { stroke: input.stroke } : {}), ...(input.strokeWidth != null ? { strokeWidth: input.strokeWidth } : {}), opacity: num(input.opacity, 1) }
    : kind === 'icon'
      ? {
          fill: 'transparent',
          fillOpacity: 0,
          stroke: input.stroke ?? input.textColor ?? '#eeeee8',
          strokeWidth: input.strokeWidth ?? 2,
          icon: input.icon,
          opacity: num(input.opacity, 1),
        }
    : linear
      ? {
          stroke: input.stroke ?? '#D9A441',
          strokeWidth: input.strokeWidth ?? 2,
          strokeOpacity: num(input.strokeOpacity, 1),
          fill: 'transparent',
          fillOpacity: 0,
          ...(input.strokeStyle ? { strokeStyle: input.strokeStyle } : {}),
          opacity: num(input.opacity, 1),
        }
      : {
          fill: input.fill ?? '#e8e8e1',
          fillOpacity: input.fillOpacity ?? (input.fill === 'transparent' ? 0 : 1),
          stroke: input.stroke ?? (input.fill === 'transparent' ? '#eeeee8' : 'transparent'),
          strokeOpacity: num(input.strokeOpacity, 1),
          strokeWidth: input.strokeWidth ?? 1.5,
          ...(input.strokeStyle ? { strokeStyle: input.strokeStyle } : {}),
          ...(input.roundCorners != null ? { roundCorners: input.roundCorners } : {}),
          ...(input.cornerRadius != null ? { cornerRadius: input.cornerRadius } : {}),
          opacity: num(input.opacity, 1),
        };
  if (input.rotation) baseStyle.rotation = input.rotation;
  if (input.locked) baseStyle.locked = true;
  if (input.gradient?.from && input.gradient?.to) baseStyle.gradient = input.gradient;
  if (input.shadow) baseStyle.shadow = input.shadow;
  if (input.link) baseStyle.link = input.link;


  const block: EditorBlock = {
    id, type: 'shape', shapeKind: kind as EditorBlock['shapeKind'], content: '', x: linear ? 0 : input.x, y: linear ? 0 : input.y,
    width: w, height: h, zIndex: z,
    ...(points ? { points } : {}),
    ...(linear
      ? {
          ...(input.pathMode ? { pathMode: input.pathMode } : {}),
          startArrowhead: { type: input.startArrowhead ?? 'none' },
          endArrowhead: { type: input.endArrowhead ?? (kind === 'arrow' ? 'filled-triangle' : 'none') },
        }
      : {}),
    ...(opts.groupId ? { groupId: opts.groupId } : {}),
    canvasStyleExt: baseStyle,
  } as unknown as EditorBlock;

  const blocks: EditorBlock[] = [block];
  let labelId: string | undefined;
  if (input.text && input.text.trim() && !linear && kind !== 'freedraw' && kind !== 'icon') {
    const fontSize = num(input.fontSize, kind === 'sticky' ? STICKY_FONT_SIZE : 20);
    labelId = agentId('t');
    blocks.push({
      id: labelId, type: 'text', content: input.text, containerId: id,
      x: input.x + w / 2, y: input.y + h / 2, width: 20, height: 26,
      fontSize, textAlign: input.textAlign ?? 'center',
      ...(input.fontFamily ? { fontFamily: input.fontFamily } : {}),
      ...(input.verticalAlign ? { verticalAlign: input.verticalAlign } : {}),
      ...(input.fontWeight ? { fontWeight: input.fontWeight } : {}),
      ...(input.letterSpacing ? { letterSpacing: input.letterSpacing } : {}),
      zIndex: z + 0.5,
      canvasStyleExt: { stroke: input.textColor ?? labelColorForFill(baseStyle.fill, baseStyle.fillOpacity) },
    } as EditorBlock);
  }
  return {
    blocks,
    hit: { id, key: input.key, type: 'shape', kind, ...(labelId ? { text: input.text, labelId } : {}), x: block.x ?? input.x, y: block.y ?? input.y, width: w, height: h },
  };
}

export interface UpdatePatch {
  x?: number; y?: number; width?: number; height?: number;
  text?: string;
  kind?: string;
  fill?: string; fillOpacity?: number; stroke?: string; strokeOpacity?: number; strokeWidth?: number; strokeStyle?: 'solid' | 'dashed' | 'dotted';
  opacity?: number; rotation?: number; roundCorners?: boolean; cornerRadius?: number; locked?: boolean;
  fontSize?: number; fontFamily?: 'sans' | 'serif' | 'mono'; textAlign?: 'left' | 'center' | 'right'; verticalAlign?: 'top' | 'middle' | 'bottom';
  textColor?: string;
  points?: [number, number][]; pathMode?: 'elbow' | 'curved';
  startArrowhead?: ArrowheadType; endArrowhead?: ArrowheadType;
  gradient?: { from: string; to: string; angle?: number } | null;
  shadow?: boolean | { x?: number; y?: number; blur?: number; color?: string } | null;
  link?: string | null;
  icon?: string;
  fontWeight?: number; letterSpacing?: number;
  fixedWidth?: boolean;
}

const STYLE_KEYS = ['fill', 'fillOpacity', 'stroke', 'strokeOpacity', 'strokeWidth', 'strokeStyle', 'opacity', 'rotation', 'roundCorners', 'cornerRadius', 'locked'] as const;

export function applyShapePatch(page: AgentPage, id: string, patch: UpdatePatch): { changed: string[] } {
  const block = page.shapes.find((s) => s.id === id);
  if (!block) throw new Error(`No shape "${id}" on page "${page.name}". Read the page to list ids.`);
  const changed: string[] = [];
  const style: CanvasStyleExt = { ...(block.canvasStyleExt ?? {}) };
  const isLabel = block.type === 'text' && !!block.containerId;
  const prevFill = style.fill;
  const prevFillOpacity = style.fillOpacity;

  if (!isLabel) {
    for (const k of ['x', 'y', 'width', 'height'] as const) {
      if (typeof patch[k] === 'number' && Number.isFinite(patch[k]!)) {
        if ((block as unknown as Record<string, unknown>)[k] !== patch[k]) { (block as unknown as Record<string, unknown>)[k] = patch[k]; changed.push(k); }
      }
    }
  }
  if (typeof patch.opacity === 'number') { style.opacity = patch.opacity; changed.push('opacity'); }
  if (typeof patch.rotation === 'number') { style.rotation = patch.rotation; changed.push('rotation'); }
  if (typeof patch.locked === 'boolean') { style.locked = patch.locked; changed.push('locked'); }
  if (!isLabel) {
    for (const k of ['fill', 'fillOpacity', 'stroke', 'strokeOpacity', 'strokeWidth', 'strokeStyle', 'roundCorners', 'cornerRadius'] as const) {
      if (patch[k] !== undefined) { (style as unknown as Record<string, unknown>)[k] = patch[k]; changed.push(k); }
    }
    if (patch.gradient !== undefined) {
      if (patch.gradient && patch.gradient.from && patch.gradient.to) style.gradient = patch.gradient;
      else delete style.gradient;
      changed.push('gradient');
    }
    if (patch.shadow !== undefined) {
      if (patch.shadow) style.shadow = patch.shadow;
      else delete style.shadow;
      changed.push('shadow');
    }
    if (patch.link !== undefined) {
      if (patch.link) style.link = patch.link; else delete style.link;
      if (block.type === 'text') { if (patch.link) block.link = patch.link; else delete block.link; }
      changed.push('link');
    }
    if (typeof patch.icon === 'string' && block.type === 'shape') {
      if (!isCanvasIcon(patch.icon)) throw new Error(`Unknown icon "${patch.icon}". Icons: ${CANVAS_ICON_NAMES.join(', ')}.`);
      if (block.shapeKind !== 'icon') throw new Error('icon only applies to kind "icon" shapes.');
      style.icon = patch.icon;
      changed.push('icon');
    }
    if (typeof patch.kind === 'string' && block.type === 'shape') {
      const next = patch.kind === 'sticky' ? 'sticky' : patch.kind === 'icon' ? 'icon' : isGeoShapeKind(patch.kind) ? patch.kind : null;
      if (!next) throw new Error(`kind "${patch.kind}" is not a geo shape kind (or "sticky").`);
      if (block.shapeKind !== next) { block.shapeKind = next as EditorBlock['shapeKind']; changed.push('kind'); }
    }
    if (patch.points) {
      if (block.type !== 'shape') throw new Error('points only apply to arrow / line shapes.');
      block.points = patch.points;
      changed.push('points');
    }
    if (patch.pathMode !== undefined && block.type === 'shape') { block.pathMode = patch.pathMode; changed.push('pathMode'); }
    if (patch.startArrowhead !== undefined && block.type === 'shape') { block.startArrowhead = { type: patch.startArrowhead }; changed.push('startArrowhead'); }
    if (patch.endArrowhead !== undefined && block.type === 'shape') { block.endArrowhead = { type: patch.endArrowhead }; changed.push('endArrowhead'); }
  }
  // Text
  const wantsText = typeof patch.text === 'string';
  if (wantsText) {
    const text = patch.text as string;
    if (block.type === 'text') {
      block.content = text; changed.push('text');
    } else if (block.type === 'frame') {
      block.content = text; changed.push('text');
    } else if (block.type === 'shape') {
      const linear = ['arrow', 'line', 'freedraw'].includes(block.shapeKind ?? '');
      const existing = boundLabelOf(page, block.id);
      if (existing) { existing.content = text; changed.push('text'); }
      else {
        const label: EditorBlock = {
          id: agentId('t'), type: 'text', content: text, containerId: block.id,
          x: (block.x ?? 0) + (block.width ?? 0) / 2, y: (block.y ?? 0) + (block.height ?? 0) / 2, width: 20, height: 26,
          fontSize: patch.fontSize ?? (linear ? 16 : block.shapeKind === 'sticky' ? STICKY_FONT_SIZE : 20),
          textAlign: 'center', zIndex: (block.zIndex ?? 0) + 0.5,
          canvasStyleExt: { stroke: patch.textColor ?? labelColorForFill(style.fill, style.fillOpacity) },
        } as unknown as EditorBlock;
        if (linear) {
          // arrows live at the root like the UI creates them
          page.shapes.push(label);
        } else {
          page.shapes.push(label);
        }
        changed.push('text(label)');
      }
    }
  }
  if (typeof patch.fixedWidth === 'boolean' && block.type === 'text') { block.fixedWidth = patch.fixedWidth; changed.push('fixedWidth'); }
  // Font fields
  const label = block.type === 'shape' ? boundLabelOf(page, block.id) : undefined;
  for (const k of ['fontSize', 'fontFamily', 'textAlign', 'verticalAlign', 'fontWeight', 'letterSpacing'] as const) {
    if (patch[k] !== undefined) {
      if (block.type === 'text') { (block as unknown as Record<string, unknown>)[k] = patch[k]; changed.push(k); }
      else if (label) { (label as unknown as Record<string, unknown>)[k] = patch[k]; changed.push(`label.${k}`); }
    }
  }
  if (patch.link !== undefined && block.type === 'text') {
    if (patch.link) block.link = patch.link; else delete block.link;
    if (!changed.includes('link')) changed.push('link');
  }
  if (typeof patch.textColor === 'string') {
    style.stroke = patch.textColor;
    if (label) { label.canvasStyleExt = { ...(label.canvasStyleExt ?? {}), stroke: patch.textColor }; changed.push('textColor'); }
    else changed.push('stroke');
  }
  // Changing a fill can flip the label's contrast. A label whose colour is still the automatic
  // value for the OLD fill (light default, or the dark/light pick we made at creation) follows
  // the new fill in either direction; an explicit custom label colour is left alone.
  if ((patch.fill !== undefined || patch.fillOpacity !== undefined) && label) {
    const stroke = label.canvasStyleExt?.stroke;
    const wasAuto = !stroke || stroke === 'var(--bone-100)' || stroke === labelColorForFill(prevFill, prevFillOpacity);
    const next = labelColorForFill(style.fill, style.fillOpacity);
    if (wasAuto && stroke !== next) {
      label.canvasStyleExt = { ...(label.canvasStyleExt ?? {}), stroke: next };
      if (!changed.includes('label.color')) changed.push('label.color');
    }
  }
  if (block.type !== 'text' || isLabel) block.canvasStyleExt = style;
  else block.canvasStyleExt = style;
  if (changed.length === 0) throw new Error(`Nothing to change on "${id}" — pass at least one of x, y, width, height, text, fill, stroke, opacity, kind, points, pathMode, arrowheads, fontSize, fontFamily, textAlign, verticalAlign, textColor, rotation, locked, gradient, shadow, link, icon, fontWeight, letterSpacing.`);
  return { changed };
}

export function deleteShapes(page: AgentPage, ids: string[]): { removed: string[] } {
  const targets = new Set(ids);
  const removed = new Set<string>();
  // deleting a shape removes its bound label
  for (const s of page.shapes) {
    if (s.type === 'text' && s.containerId && ids.includes(s.containerId)) targets.add(s.id);
  }
  page.shapes = page.shapes.filter((s) => {
    if (targets.has(s.id)) { removed.add(s.id); return false; }
    return true;
  });
  page.bindings = (page.bindings ?? []).filter((b) => !targets.has(b.shapeId) && !targets.has(b.targetId));
  return { removed: [...removed] };
}

export interface ConnectEnd {
  id?: string;
  side?: Side;
  fixedPoint?: [number, number];
  x?: number;
  y?: number;
}

export interface ConnectOptions {
  from: string | ConnectEnd;
  to: string | ConnectEnd;
  pathMode?: 'elbow' | 'curved';
  stroke?: string;
  strokeWidth?: number;
  label?: string;
  startArrowhead?: ArrowheadType;
  endArrowhead?: ArrowheadType;
  waypoints?: [number, number][];
  /** Colour of the label chip text (default light 'var(--bone-100)' for dark boards; pass the system ink on light pages). */
  labelColor?: string;
  zIndex?: number;
}

const centerOf = (b: EditorBlock): [number, number] => [(b.x ?? 0) + (b.width ?? 0) / 2, (b.y ?? 0) + (b.height ?? 0) / 2];

function defaultSides(src: EditorBlock, dst: EditorBlock): { start: Side; end: Side } {
  const [sx, sy] = centerOf(src);
  const [dx, dy] = centerOf(dst);
  const horizontal = Math.abs(dx - sx) >= Math.abs(dy - sy);
  if (horizontal) return dx >= sx ? { start: 'right', end: 'left' } : { start: 'left', end: 'right' };
  return dy >= sy ? { start: 'bottom', end: 'top' } : { start: 'top', end: 'bottom' };
}

/** Create a connector between shapes (bound) or points (free), with binding records. */
export function connectShapes(page: AgentPage, opts: ConnectOptions): { shapeId: string; labelId?: string; bindings: AgentBinding[] } {
  const norm = (e: string | ConnectEnd): ConnectEnd => (typeof e === 'string' ? { id: e } : e);
  const from = norm(opts.from);
  const to = norm(opts.to);
  if (!from.id && (from.x == null || from.y == null) && !from.fixedPoint) throw new Error('from needs an id (shape id) or x/y point.');
  if (!to.id && (to.x == null || to.y == null) && !to.fixedPoint) throw new Error('to needs an id (shape id) or x/y point.');
  const srcBlock = from.id ? page.shapes.find((s) => s.id === from.id) : undefined;
  const dstBlock = to.id ? page.shapes.find((s) => s.id === to.id) : undefined;
  if (from.id && !srcBlock) throw new Error(`from shape "${from.id}" not found on page "${page.name}".`);
  if (to.id && !dstBlock) throw new Error(`to shape "${to.id}" not found on page "${page.name}".`);
  if (from.id && to.id && from.id === to.id) throw new Error('An arrow needs two different shapes (or a free point).');

  const shapeId = agentId('a');
  const mids: [number, number][] = [];
  // aim points for bound ends (resolvePoints uses the first/last mid as the aim target)
  const autoSides = srcBlock && dstBlock && (from.side == null || to.side == null) ? defaultSides(srcBlock, dstBlock) : null;
  const srcSide = from.side ?? autoSides?.start;
  const dstSide = to.side ?? autoSides?.end;

  const bindings: AgentBinding[] = [];
  if (srcBlock) {
    bindings.push({ id: `b_${shapeId}_start`, shapeId, end: 'start', targetId: srcBlock.id, ...(srcSide ? { side: srcSide } : {}), ...(from.fixedPoint ? { fixedPoint: from.fixedPoint } : {}) });
  } else {
    const pt: [number, number] = from.fixedPoint ?? [from.x ?? 0, from.y ?? 0];
    mids.push(pt);
  }
  for (const wp of opts.waypoints ?? []) mids.push(wp);
  if (dstBlock) {
    bindings.push({ id: `b_${shapeId}_end`, shapeId, end: 'end', targetId: dstBlock.id, ...(dstSide ? { side: dstSide } : {}), ...(to.fixedPoint ? { fixedPoint: to.fixedPoint } : {}) });
  } else {
    const pt: [number, number] = to.fixedPoint ?? [to.x ?? 0, to.y ?? 0];
    mids.push(pt);
  }

  const arrow: EditorBlock = {
    id: shapeId, type: 'shape', shapeKind: 'arrow', content: '', x: 0, y: 0, width: 0, height: 0,
    points: mids,
    ...(opts.pathMode ? { pathMode: opts.pathMode } : {}),
    startArrowhead: { type: opts.startArrowhead ?? 'none' },
    endArrowhead: { type: opts.endArrowhead ?? 'filled-triangle' },
    zIndex: opts.zIndex ?? nextZ(page),
    canvasStyleExt: { stroke: opts.stroke ?? '#D9A441', strokeWidth: opts.strokeWidth ?? 2, strokeOpacity: 1, fill: 'transparent', fillOpacity: 0, opacity: 1 },
  } as unknown as EditorBlock;
  page.shapes.push(arrow);
  page.bindings.push(...bindings);

  let labelId: string | undefined;
  if (opts.label && opts.label.trim()) {
    labelId = agentId('t');
    page.shapes.push({
      id: labelId, type: 'text', content: opts.label, containerId: shapeId, x: 0, y: 0, width: 20, height: 26,
      fontSize: 16, textAlign: 'center', zIndex: (arrow.zIndex ?? 0) + 0.5,
      canvasStyleExt: { stroke: opts.labelColor ?? 'var(--bone-100)' },
    } as unknown as EditorBlock);
  }
  return { shapeId, labelId, bindings };
}

export type ArrangeOp = 'align-left' | 'align-center-h' | 'align-right' | 'align-top' | 'align-middle-v' | 'align-bottom' | 'distribute-h' | 'distribute-v' | 'row' | 'column' | 'grid';

export function arrangeShapes(page: AgentPage, ids: string[], op: ArrangeOp, opts: { gap?: number; cols?: number } = {}): { moved: string[] } {
  const gap = opts.gap ?? 24;
  const blocks = ids.map((id) => {
    const b = page.shapes.find((s) => s.id === id);
    if (!b) throw new Error(`No shape "${id}" on page "${page.name}".`);
    return b;
  });
  if (blocks.length < 2) throw new Error('arrange needs at least two shape ids.');
  const box = (b: EditorBlock) => ({ x: b.x ?? 0, y: b.y ?? 0, w: b.width ?? 0, h: b.height ?? 0 });
  const minX = Math.min(...blocks.map((b) => box(b).x));
  const minY = Math.min(...blocks.map((b) => box(b).y));
  const maxX = Math.max(...blocks.map((b) => box(b).x + box(b).w));
  const maxY = Math.max(...blocks.map((b) => box(b).y + box(b).h));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  switch (op) {
    case 'align-left': for (const b of blocks) b.x = minX; break;
    case 'align-right': for (const b of blocks) b.x = maxX - box(b).w; break;
    case 'align-center-h': for (const b of blocks) b.x = cx - box(b).w / 2; break;
    case 'align-top': for (const b of blocks) b.y = minY; break;
    case 'align-bottom': for (const b of blocks) b.y = maxY - box(b).h; break;
    case 'align-middle-v': for (const b of blocks) b.y = cy - box(b).h / 2; break;
    case 'distribute-h': {
      const sorted = [...blocks].sort((a, c) => box(a).x - box(c).x);
      const total = sorted.reduce((s, b) => s + box(b).w, 0);
      const span = maxX - minX;
      const g = sorted.length > 1 ? Math.max(0, (span - total) / (sorted.length - 1)) : 0;
      let x = minX;
      for (const b of sorted) { b.x = x; x += box(b).w + g; }
      break;
    }
    case 'distribute-v': {
      const sorted = [...blocks].sort((a, c) => box(a).y - box(c).y);
      const total = sorted.reduce((s, b) => s + box(b).h, 0);
      const span = maxY - minY;
      const g = sorted.length > 1 ? Math.max(0, (span - total) / (sorted.length - 1)) : 0;
      let y = minY;
      for (const b of sorted) { b.y = y; y += box(b).h + g; }
      break;
    }
    case 'row': {
      const order = blocks;
      let x = minX;
      for (const b of order) { b.x = x; b.y = minY; x += box(b).w + gap; }
      break;
    }
    case 'column': {
      let y = minY;
      for (const b of blocks) { b.x = minX; b.y = y; y += box(b).h + gap; }
      break;
    }
    case 'grid': {
      const cols = Math.max(1, Math.min(opts.cols ?? Math.ceil(Math.sqrt(blocks.length)), blocks.length));
      const cellW = Math.max(...blocks.map((b) => box(b).w)) + gap;
      const cellH = Math.max(...blocks.map((b) => box(b).h)) + gap;
      blocks.forEach((b, i) => {
        b.x = minX + (i % cols) * cellW;
        b.y = minY + Math.floor(i / cols) * cellH;
      });
      break;
    }
    default:
      throw new Error(`Unknown arrange op "${op}".`);
  }
  return { moved: ids };
}

export function clampNumber(v: unknown, fb: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fb;
}
