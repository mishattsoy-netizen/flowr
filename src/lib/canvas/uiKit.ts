/**
 * UI-kit components for design pages — themed by the vault's design system (designTheme.ts; the
 * default `flowr` system is the running Flowr app: dark ground, blue action buttons, neutral
 * bone-10 buttons without strokes, flat mono cards, rounded-square pills, Libertinus headings +
 * DM Sans everything else). Components are groups of ordinary editable shapes.
 */
import type { EditorBlock } from '@/data/store.types';
import { agentId, buildShapeEntry, nextZ, type AgentPage, type ShapeInput, type ShapeHitResult } from './agentOps';
import type { CanvasTheme } from './designTheme';

export const COMPONENT_TYPES = ['button', 'input', 'card', 'navbar', 'browser', 'phone', 'toggle', 'avatar', 'chip', 'tabs'] as const;
export type ComponentType = (typeof COMPONENT_TYPES)[number];

export interface ComponentInput {
  key?: string;
  type: ComponentType;
  x: number;
  y: number;
  width?: number;
  height?: number;
  /** Button label, input placeholder, card title, brand name (navbar/browser), avatar initials, toggle/chip label. */
  text?: string;
  /** Button / card URL — clickable in exports (and ctrl/cmd-click on the board). */
  link?: string;
  /** primary = brand-blue action (default); secondary = bone-10 fill no stroke; ghost; light (surface); outline; dark (surface-strong); accent (rare). */
  variant?: 'primary' | 'secondary' | 'ghost' | 'light' | 'outline' | 'dark' | 'accent';
  size?: 'sm' | 'md' | 'lg';
  /** Navbar links / tab labels. */
  items?: string[];
  /** Active tab index (tabs). */
  active?: number;
  /** Explicit overrides (rare — prefer the design system tokens). */
  accent?: string;
  surface?: string;
  ink?: string;
  /** Soft shadow (the system keeps cards flat; only popup-like frames may use one). */
  shadow?: boolean;
  radius?: number;
  disabled?: boolean;
  fontSize?: number;
}

export interface ComponentResult {
  type: ComponentType;
  key?: string;
  ids: string[];
  groupId: string;
  bounds: { x: number; y: number; width: number; height: number };
  /** Inner content box for browser/phone frames. */
  inner?: { x: number; y: number; width: number; height: number };
}

function makePush(page: AgentPage, zStart: number): { push: (i: ShapeInput) => ShapeHitResult } {
  let z = zStart;
  return {
    push: (input: ShapeInput): ShapeHitResult => {
      const res = buildShapeEntry(page, input, { zIndex: z });
      z += 1;
      page.shapes.push(...res.blocks);
      return res.hit;
    },
  };
}

export function buildComponent(page: AgentPage, input: ComponentInput, t: CanvasTheme): ComponentResult {
  if (!COMPONENT_TYPES.includes(input.type)) throw new Error(`Unknown component "${String(input.type)}" — one of: ${COMPONENT_TYPES.join(', ')}.`);
  if (typeof input.x !== 'number' || typeof input.y !== 'number') throw new Error('Component needs numeric x and y.');
  const groupId = agentId('g');
  const { push } = makePush(page, nextZ(page));
  const ids: string[] = [];
  const before = page.shapes.length;
  const C = t.colors;
  const surfaceOverride = input.surface;
  const inkOverride = input.ink;
  const accentColor = input.accent ?? C.accent;
  const W = { body: t.weights.body, medium: t.weights.medium, heading: t.weights.heading, strong: t.weights.strong, label: t.weights.label };
  const F = t.fonts;
  const R = t.radii;
  let bounds: ComponentResult['bounds'];
  let inner: ComponentResult['inner'];
  const add = (i: ShapeInput): ShapeHitResult => {
    const hit = push(i);
    ids.push(hit.id, ...(hit.labelId ? [hit.labelId] : []));
    return hit;
  };

  switch (input.type) {
    case 'button': {
      const size = input.size ?? 'md';
      const h = input.height ?? (size === 'sm' ? 32 : size === 'lg' ? 44 : 36);
      const fs = input.fontSize ?? (size === 'sm' ? 12 : size === 'lg' ? 15 : 14);
      const label = input.text ?? 'Button';
      const padX = size === 'sm' ? 12 : size === 'lg' ? 28 : 16;
      const w = input.width ?? Math.max(76, Math.ceil(label.length * fs * 0.56 + padX * 2));
      const variant = input.variant ?? 'primary';
      const fill =
        variant === 'primary' ? C.blue
          : variant === 'accent' ? accentColor
            : variant === 'secondary' ? C.rule10
              : variant === 'dark' ? C.surfaceStrong
                : variant === 'light' ? (surfaceOverride ?? C.surface)
                  : 'transparent';
      const textColor =
        variant === 'primary' ? C.onBlue
          : variant === 'accent' ? C.onAccent
            : variant === 'ghost' ? C.ink70
              : (inkOverride ?? C.ink);
      const stroke =
        variant === 'outline' ? C.rule15
          : variant === 'light' ? C.rule10
            : 'transparent';
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill, fillOpacity: fill === 'transparent' ? 0 : 1,
        stroke, strokeWidth: 1,
        cornerRadius: input.radius ?? (size === 'sm' ? R.chip : size === 'lg' ? R.card : R.control),
        text: label, fontSize: fs, fontFamily: F.body, fontWeight: W.medium, textColor,
        opacity: input.disabled ? 0.45 : 1,
        link: input.link,
        shadow: input.shadow ?? false,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    case 'input': {
      const h = input.height ?? 36;
      const w = input.width ?? 280;
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill: C.ground, fillOpacity: 0,
        stroke: C.rule15, strokeWidth: 1, cornerRadius: input.radius ?? R.control,
        text: input.text ?? 'Placeholder', fontSize: input.fontSize ?? 14, fontFamily: F.body, fontWeight: W.body,
        textAlign: 'left', verticalAlign: 'middle',
        textColor: input.text ? (inkOverride ?? C.ink) : C.ink30,
        link: input.link, shadow: false,
        opacity: input.disabled ? 0.5 : 1,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    case 'card': {
      const w = input.width ?? 360;
      const h = input.height ?? 200;
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill: surfaceOverride ?? C.surface, fillOpacity: 1,
        stroke: C.rule10, strokeWidth: 1, cornerRadius: input.radius ?? R.card,
        text: input.text, fontSize: input.fontSize ?? 18, fontFamily: F.display, fontWeight: W.heading,
        textAlign: 'left', verticalAlign: 'top', textColor: inkOverride ?? C.ink,
        link: input.link, shadow: input.shadow ?? false,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    case 'navbar': {
      const w = input.width ?? 1200;
      const h = input.height ?? 64;
      const items = input.items?.length ? input.items : ['Product', 'Templates', 'Pricing'];
      const brand = input.text ?? 'Brand';
      add({ kind: 'rect', x: input.x, y: input.y, width: w, height: h, fill: surfaceOverride ?? C.ground, fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
      add({ kind: 'rect', x: input.x, y: input.y + h - 1, width: w, height: 1, fill: C.rule10, fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
      // Brand mark: small rounded-square in the action blue + wordmark in Libertinus Serif.
      add({ kind: 'rect', x: input.x + 24, y: input.y + (h - 26) / 2, width: 26, height: 26, fill: C.blue, fillOpacity: 1, stroke: 'transparent', cornerRadius: R.chip });
      add({ type: 'text', x: input.x + 60, y: input.y + (h - 24) / 2, text: brand, fontSize: 20, fontFamily: F.display, fontWeight: W.heading, textColor: inkOverride ?? C.ink });
      const ctaW = 104;
      let nx = input.x + w - 24 - ctaW - 28 - items.length * 76;
      for (const it of items) {
        add({ type: 'text', x: nx, y: input.y + (h - 19) / 2, text: it, fontSize: 14, fontFamily: F.body, fontWeight: W.body, textColor: C.ink70 });
        nx += 76;
      }
      const ctaH = 34;
      add({
        kind: 'rect', x: input.x + w - 24 - ctaW, y: input.y + (h - ctaH) / 2, width: ctaW, height: ctaH,
        fill: C.blue, fillOpacity: 1, stroke: 'transparent', cornerRadius: R.control,
        text: 'Get started', fontSize: 13, fontFamily: F.body, fontWeight: W.medium, textColor: C.onBlue,
        link: input.link,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    case 'browser': {
      const w = input.width ?? 1280;
      const h = input.height ?? 800;
      const chrome = 44;
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill: C.ground, fillOpacity: 1, stroke: C.rule12, strokeWidth: 1,
        cornerRadius: input.radius ?? R.card, shadow: input.shadow ?? false,
      });
      add({ kind: 'rect', x: input.x + 1, y: input.y + 1, width: w - 2, height: chrome, fill: C.panel, fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
      add({ kind: 'rect', x: input.x + 1, y: input.y + chrome, width: w - 2, height: 1, fill: C.rule10, fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
      for (let i = 0; i < 3; i++) {
        add({ kind: 'ellipse', x: input.x + 18 + i * 18, y: input.y + chrome / 2 - 5, width: 10, height: 10, fill: C.ink30, fillOpacity: 1, stroke: 'transparent' });
      }
      const urlW = Math.min(420, Math.max(220, Math.floor(w * 0.34)));
      add({
        kind: 'rect', x: input.x + Math.floor((w - urlW) / 2), y: input.y + chrome / 2 - 13, width: urlW, height: 26,
        fill: C.rule06, fillOpacity: 1, stroke: 'transparent', cornerRadius: R.chip,
        text: input.text ?? 'https://flowr.local', fontSize: 12, fontFamily: F.mono, fontWeight: W.body, textAlign: 'center', textColor: C.ink60,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      inner = { x: input.x + 1, y: input.y + chrome + 1, width: w - 2, height: h - chrome - 2 };
      break;
    }
    case 'phone': {
      const w = input.width ?? 390;
      const h = input.height ?? 844;
      const bezel = 10;
      const radius = input.radius ?? R.sheet;
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill: C.appDark, fillOpacity: 1, stroke: 'transparent', strokeWidth: 1,
        cornerRadius: radius, shadow: input.shadow ?? false,
      });
      add({ kind: 'rect', x: input.x + bezel, y: input.y + bezel, width: w - bezel * 2, height: h - bezel * 2, fill: C.ground, fillOpacity: 1, stroke: 'transparent', cornerRadius: Math.max(0, radius - bezel) });
      const notchW = 100;
      add({ kind: 'pill', x: input.x + Math.floor((w - notchW) / 2), y: input.y + bezel + 10, width: notchW, height: 26, fill: C.appDark, fillOpacity: 1, stroke: 'transparent' });
      add({ type: 'text', x: input.x + 30, y: input.y + bezel + 12, text: input.text ?? '9:41', fontSize: 14, fontFamily: F.body, fontWeight: W.medium, textColor: C.ink });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      inner = { x: input.x + bezel + 16, y: input.y + bezel + 54, width: w - (bezel + 16) * 2, height: h - bezel * 2 - 84 };
      break;
    }
    case 'toggle': {
      const on = input.variant !== 'secondary';
      const w = input.width ?? 38;
      const h = input.height ?? 22;
      add({ kind: 'pill', x: input.x, y: input.y, width: w, height: h, fill: on ? C.blue : C.rule15, fillOpacity: 1, stroke: 'transparent' });
      add({ kind: 'ellipse', x: on ? input.x + w - h + 2 : input.x + 2, y: input.y + 2, width: h - 4, height: h - 4, fill: '#ffffff', fillOpacity: 1, stroke: 'transparent' });
      if (input.text?.trim()) add({ type: 'text', x: input.x + w + 10, y: input.y + (h - 19) / 2, text: input.text, fontSize: 14, fontFamily: F.body, fontWeight: W.body, textColor: C.ink70 });
      bounds = { x: input.x, y: input.y, width: w + (input.text ? 10 + input.text.length * 8 : 0), height: h };
      break;
    }
    case 'avatar': {
      const d = input.width ?? 40;
      const h = input.height ?? d;
      const initials = (input.text ?? 'FL').slice(0, 3).toUpperCase();
      add({
        kind: 'ellipse', x: input.x, y: input.y, width: d, height: h,
        fill: surfaceOverride ?? C.headerFill, fillOpacity: 1, stroke: 'transparent',
        text: initials, fontSize: input.fontSize ?? Math.round(Math.min(d, h) * 0.36), fontFamily: F.body, fontWeight: W.strong, textColor: inkOverride ?? C.ink, link: input.link,
      });
      bounds = { x: input.x, y: input.y, width: d, height: h };
      break;
    }
    case 'chip': {
      const label = input.text ?? 'Chip';
      const fs = input.fontSize ?? 12;
      const h = input.height ?? (input.size === 'sm' ? 22 : 24);
      const w = input.width ?? Math.ceil(label.length * fs * 0.56 + 20);
      const variant = input.variant ?? 'light';
      // Rounded-square pills (radius 6). primary/accent = the selected blue pill; ghost = hairline outline; light/default = rule-06 fill, no stroke.
      const selected = variant === 'primary' || variant === 'accent';
      const fill = selected ? C.blueSoft : variant === 'ghost' || variant === 'outline' ? 'transparent' : C.rule06;
      const color = selected ? (inkOverride ?? C.ink) : (inkOverride ?? C.ink90);
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h, fill, fillOpacity: fill === 'transparent' ? 0 : 1,
        stroke: selected ? C.blue : variant === 'ghost' || variant === 'outline' ? C.rule10 : 'transparent', strokeWidth: 1, cornerRadius: input.radius ?? R.chip,
        text: label, fontSize: fs, fontFamily: F.body, fontWeight: W.label, textColor: color, link: input.link,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    case 'tabs': {
      const items = input.items?.length ? input.items : ['Overview', 'Price', 'Reviews'];
      const active = Math.max(0, Math.min(items.length - 1, input.active ?? 0));
      const fs = input.fontSize ?? 13;
      const w = input.width ?? items.reduce((s, tx) => s + Math.ceil(tx.length * fs * 0.56 + 26), 0) + 8;
      const h = input.height ?? 34;
      add({ kind: 'rect', x: input.x, y: input.y, width: w, height: h, fill: C.rule06, fillOpacity: 1, stroke: 'transparent', cornerRadius: input.radius ?? R.strip });
      const cell = (w - 8) / items.length;
      add({ kind: 'rect', x: input.x + 4 + active * cell, y: input.y + 4, width: cell, height: h - 8, fill: C.rule12, fillOpacity: 1, stroke: 'transparent', cornerRadius: Math.max(R.chip, (input.radius ?? R.strip) - 2) });
      items.forEach((label, i) => {
        add({ type: 'text', x: input.x + 4 + i * cell, y: input.y + (h - 18) / 2, width: cell, text: label, fontSize: fs, fontFamily: F.body, fontWeight: i === active ? W.medium : W.body, textColor: i === active ? C.ink : C.ink60, textAlign: 'center' });
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    default:
      throw new Error(`Unknown component type "${String(input.type)}".`);
  }

  // Everything this component added shares one groupId (moves as one in board + Layers).
  for (const b of page.shapes.slice(before)) {
    const blk = b as EditorBlock & { groupId?: string; containerId?: string };
    if (ids.includes(blk.id) || (blk.containerId && ids.includes(blk.containerId))) blk.groupId = groupId;
  }
  return { type: input.type, key: input.key, ids, groupId, bounds, ...(inner ? { inner } : {}) };
}
