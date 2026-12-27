/**
 * UI-kit components for design pages — themed by the vault's design system (designTheme.ts).
 * Every colour, radius, weight and font comes from the design system tokens (default `flowr`),
 * so a design page, an HTML/PDF and an interactive page built from the same system match.
 * Components are groups of ordinary editable shapes.
 */
import type { EditorBlock, CanvasStyleExt } from '@/data/store.types';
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
  variant?: 'primary' | 'accent' | 'secondary' | 'ghost' | 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  /** Navbar links / tab labels. */
  items?: string[];
  /** Active tab index (tabs). */
  active?: number;
  /** Explicit overrides (rare — prefer the design system tokens). */
  accent?: string;
  surface?: string;
  ink?: string;
  /** Soft shadow (the system keeps cards flat; only mockup frames may use one). */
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

function palette(t: CanvasTheme, input: ComponentInput) {
  return {
    accent: input.accent ?? t.colors.accent,
    onAccent: input.accent ? t.colors.onAccent : t.colors.onAccent,
    surface: input.surface ?? t.colors.surface,
    ground: t.colors.ground,
    ink: input.ink ?? t.colors.ink,
    ink90: t.colors.ink90,
    ink70: t.colors.ink70,
    ink60: t.colors.ink60,
    rule: t.colors.rule12,
    ruleStrong: t.colors.rule15,
    headerFill: t.colors.headerFill,
    blue: t.colors.blue,
  };
}

export function buildComponent(page: AgentPage, input: ComponentInput, t: CanvasTheme): ComponentResult {
  if (!COMPONENT_TYPES.includes(input.type)) throw new Error(`Unknown component "${String(input.type)}" — one of: ${COMPONENT_TYPES.join(', ')}.`);
  if (typeof input.x !== 'number' || typeof input.y !== 'number') throw new Error('Component needs numeric x and y.');
  const groupId = agentId('g');
  const { push } = makePush(page, nextZ(page));
  const ids: string[] = [];
  const p = palette(t, input);
  const before = page.shapes.length;
  const W = { body: t.weights.body, heading: t.weights.heading, strong: t.weights.strong, label: t.weights.label };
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
      const h = input.height ?? (size === 'sm' ? 36 : size === 'lg' ? 52 : 44);
      const fs = input.fontSize ?? (size === 'sm' ? 13 : size === 'lg' ? 16 : 14);
      const label = input.text ?? 'Button';
      const padX = size === 'sm' ? 16 : size === 'lg' ? 26 : 20;
      const w = input.width ?? Math.max(88, Math.ceil(label.length * fs * 0.56 + padX * 2));
      // Primary = system ink (mono, like the Flowr app); accent is the one-moment colour — use `accent` only when the page wants the accent on a CTA.
      const variant = input.variant ?? 'primary';
      const inkFill = t.theme === 'dark' ? t.colors.ink : t.colors.ink;
      const inkText = t.theme === 'dark' ? t.colors.ground : t.colors.surface;
      const fill = variant === 'primary' ? inkFill : variant === 'accent' ? p.accent : variant === 'light' ? p.surface : variant === 'secondary' ? t.colors.surfaceStrong : 'transparent';
      const textColor = variant === 'primary' ? inkText : variant === 'accent' ? t.colors.onAccent : p.ink;
      const stroke = variant === 'secondary' || variant === 'light' ? p.rule : variant === 'ghost' ? p.ruleStrong : 'transparent';
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill, fillOpacity: fill === 'transparent' ? 0 : 1,
        stroke, strokeWidth: 1, cornerRadius: input.radius ?? R.control,
        text: label, fontSize: fs, fontFamily: F.body, fontWeight: W.strong, textColor,
        opacity: input.disabled ? 0.45 : 1,
        link: input.link,
        shadow: input.shadow ?? false,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    case 'input': {
      const h = input.height ?? 44;
      const w = input.width ?? 320;
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill: input.surface ?? p.ground, fillOpacity: 1,
        stroke: p.ruleStrong, strokeWidth: 1, cornerRadius: input.radius ?? R.control,
        text: input.text ?? 'Placeholder', fontSize: input.fontSize ?? 14, fontFamily: F.body, fontWeight: W.body,
        textAlign: 'left', verticalAlign: 'middle',
        textColor: input.text ? p.ink : p.ink60,
        link: input.link, shadow: false,
        opacity: input.disabled ? 0.5 : 1,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    case 'card': {
      const w = input.width ?? 360;
      const h = input.height ?? 200;
      const dark = input.variant === 'dark' || t.theme === 'dark';
      const bg = input.surface ?? (dark ? t.colors.surfaceStrong : p.surface);
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill: bg, fillOpacity: 1,
        stroke: p.rule, strokeWidth: 1, cornerRadius: input.radius ?? R.card,
        text: input.text, fontSize: input.fontSize ?? t.heading.h3, fontFamily: F.display, fontWeight: W.heading,
        textAlign: 'left', verticalAlign: 'top', textColor: input.ink ?? (dark ? t.colors.ink : t.colors.ink),
        link: input.link, shadow: input.shadow ?? false,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      break;
    }
    case 'navbar': {
      const w = input.width ?? 1200;
      const h = input.height ?? 64;
      const items = input.items?.length ? input.items : ['Product', 'Pricing', 'Docs'];
      const brand = input.text ?? 'Brand';
      const dark = input.variant === 'dark' || t.theme === 'dark';
      const bg = dark ? t.colors.surfaceStrong : p.ground;
      const text = p.ink;
      add({ kind: 'rect', x: input.x, y: input.y, width: w, height: h, fill: bg, fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
      // hairline under the bar
      add({ kind: 'rect', x: input.x, y: input.y + h - 1, width: w, height: 1, fill: p.ruleStrong, fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
      // brand mark: small ink square with accent dot? keep mono: ink square + brand name in display serif
      add({ kind: 'rect', x: input.x + 24, y: input.y + (h - 24) / 2, width: 24, height: 24, fill: p.ink, fillOpacity: 1, stroke: 'transparent', cornerRadius: R.chip });
      add({ type: 'text', x: input.x + 58, y: input.y + (h - 24) / 2, text: brand, fontSize: 20, fontFamily: F.display, fontWeight: W.heading, textColor: text });
      const ctaW = 104;
      let nx = input.x + w - 24 - ctaW - 28 - items.length * 76;
      for (const it of items) {
        add({ type: 'text', x: nx, y: input.y + (h - 19) / 2, text: it, fontSize: 14, fontFamily: F.body, fontWeight: W.body, textColor: p.ink70 });
        nx += 76;
      }
      // CTA button (primary, system-style)
      const ctaH = 34;
      add({
        kind: 'rect', x: input.x + w - 24 - ctaW, y: input.y + (h - ctaH) / 2, width: ctaW, height: ctaH,
        fill: p.ink, fillOpacity: 1, stroke: 'transparent', cornerRadius: R.control,
        text: 'Get started', fontSize: 13, fontFamily: F.body, fontWeight: W.strong, textColor: t.theme === 'dark' ? t.colors.ground : t.colors.surface,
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
        fill: p.surface, fillOpacity: 1, stroke: p.ruleStrong, strokeWidth: 1,
        cornerRadius: input.radius ?? R.panel, shadow: input.shadow ?? false,
      });
      add({ kind: 'rect', x: input.x + 1, y: input.y + 1, width: w - 2, height: chrome, fill: t.colors.surfaceStrong, fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
      add({ kind: 'rect', x: input.x + 1, y: input.y + chrome, width: w - 2, height: 1, fill: p.rule, fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
      for (let i = 0; i < 3; i++) {
        add({ kind: 'ellipse', x: input.x + 18 + i * 18, y: input.y + chrome / 2 - 5, width: 10, height: 10, fill: p.ruleStrong, fillOpacity: 1, stroke: 'transparent' });
      }
      const urlW = Math.min(420, Math.max(220, Math.floor(w * 0.34)));
      add({
        kind: 'rect', x: input.x + Math.floor((w - urlW) / 2), y: input.y + chrome / 2 - 13, width: urlW, height: 26,
        fill: p.ground, fillOpacity: 1, stroke: p.rule, strokeWidth: 1, cornerRadius: R.chip,
        text: input.text ?? 'https://flowr.local', fontSize: 12, fontFamily: F.mono, fontWeight: W.body, textAlign: 'center', textColor: p.ink60,
      });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      inner = { x: input.x + 1, y: input.y + chrome + 1, width: w - 2, height: h - chrome - 2 };
      break;
    }
    case 'phone': {
      const w = input.width ?? 390;
      const h = input.height ?? 844;
      const bezel = 10;
      const radius = input.radius ?? 44;
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h,
        fill: p.ink, fillOpacity: 1, stroke: 'transparent', strokeWidth: 1,
        cornerRadius: radius, shadow: input.shadow ?? false,
      });
      add({ kind: 'rect', x: input.x + bezel, y: input.y + bezel, width: w - bezel * 2, height: h - bezel * 2, fill: p.ground, fillOpacity: 1, stroke: 'transparent', cornerRadius: Math.max(0, radius - bezel) });
      const notchW = 104;
      add({ kind: 'pill', x: input.x + Math.floor((w - notchW) / 2), y: input.y + bezel + 10, width: notchW, height: 28, fill: p.ink, fillOpacity: 1, stroke: 'transparent' });
      add({ type: 'text', x: input.x + 30, y: input.y + bezel + 15, text: input.text ?? '9:41', fontSize: 14, fontFamily: F.body, fontWeight: W.strong, textColor: p.ink });
      bounds = { x: input.x, y: input.y, width: w, height: h };
      inner = { x: input.x + bezel + 16, y: input.y + bezel + 56, width: w - (bezel + 16) * 2, height: h - bezel * 2 - 88 };
      break;
    }
    case 'toggle': {
      const on = input.variant !== 'secondary';
      const w = input.width ?? 48;
      const h = input.height ?? 26;
      add({ kind: 'pill', x: input.x, y: input.y, width: w, height: h, fill: on ? p.ink : p.ruleStrong, fillOpacity: 1, stroke: on ? 'transparent' : p.ruleStrong, strokeWidth: 1 });
      add({ kind: 'ellipse', x: on ? input.x + w - h + 3 : input.x + 3, y: input.y + 3, width: h - 6, height: h - 6, fill: p.surface, fillOpacity: 1, stroke: 'transparent' });
      if (input.text?.trim()) add({ type: 'text', x: input.x + w + 10, y: input.y + (h - 20) / 2, text: input.text, fontSize: 14, fontFamily: F.body, fontWeight: W.body, textColor: p.ink70 });
      bounds = { x: input.x, y: input.y, width: w + (input.text ? 10 + input.text.length * 8 : 0), height: h };
      break;
    }
    case 'avatar': {
      const d = input.width ?? 40;
      const h = input.height ?? d;
      const initials = (input.text ?? 'FL').slice(0, 3).toUpperCase();
      add({
        kind: 'ellipse', x: input.x, y: input.y, width: d, height: h,
        fill: input.surface ?? p.headerFill, fillOpacity: 1, stroke: p.rule, strokeWidth: 1,
        text: initials, fontSize: input.fontSize ?? Math.round(Math.min(d, h) * 0.36), fontFamily: F.body, fontWeight: W.strong, textColor: p.ink, link: input.link,
      });
      bounds = { x: input.x, y: input.y, width: d, height: h };
      break;
    }
    case 'chip': {
      const label = input.text ?? 'Chip';
      const fs = input.fontSize ?? 12;
      const h = input.height ?? (input.size === 'sm' ? 24 : 28);
      const w = input.width ?? Math.ceil(label.length * fs * 0.56 + 20);
      const variant = input.variant ?? 'light';
      const fill = variant === 'primary' ? p.accent : variant === 'dark' ? p.headerFill : variant === 'ghost' ? 'transparent' : t.theme === 'dark' ? p.headerFill : p.ground;
      const color = variant === 'primary' ? t.colors.onAccent : p.ink90;
      add({
        kind: 'rect', x: input.x, y: input.y, width: w, height: h, fill, fillOpacity: fill === 'transparent' ? 0 : 1,
        stroke: variant === 'primary' ? 'transparent' : p.rule, strokeWidth: 1, cornerRadius: input.radius ?? R.chip,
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
      const h = input.height ?? 38;
      add({ kind: 'rect', x: input.x, y: input.y, width: w, height: h, fill: t.colors.surfaceStrong, fillOpacity: 1, stroke: 'transparent', cornerRadius: input.radius ?? R.control });
      const cell = (w - 8) / items.length;
      add({ kind: 'rect', x: input.x + 4 + active * cell, y: input.y + 4, width: cell, height: h - 8, fill: p.surface, fillOpacity: 1, stroke: p.rule, strokeWidth: 1, cornerRadius: Math.max(0, (input.radius ?? R.control) - 3) });
      items.forEach((label, i) => {
        add({ type: 'text', x: input.x + 4 + i * cell, y: input.y + (h - 18) / 2, width: cell, text: label, fontSize: fs, fontFamily: F.body, fontWeight: i === active ? W.strong : W.body, textColor: i === active ? p.ink : p.ink60, textAlign: 'center' });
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
