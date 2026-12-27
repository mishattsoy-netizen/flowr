/**
 * UI-kit components for design pages (S8 polish): buttons (with links), inputs, cards,
 * navbars, browser + phone frames, toggles, avatars, chips, tabs. Each component is built
 * from ordinary canvas shapes (grouped, so it moves as one in the board/Layers), which means
 * the user can still edit every part and the SVG/PNG/PDF exporters need no special cases.
 */
import type { EditorBlock } from '@/data/store.types';
import { agentId, buildShapeEntry, nextZ, type AgentPage, type ShapeInput, type ShapeHitResult } from './agentOps';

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
  variant?: 'primary' | 'secondary' | 'ghost' | 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  /** Navbar links / tab labels. */
  items?: string[];
  /** Active tab index (tabs). */
  active?: number;
  /** Accent colour override (default amber #D9A441). */
  accent?: string;
  /** Surface colour override for cards / frames / inputs. */
  surface?: string;
  /** Ink (text) colour override. */
  ink?: string;
  /** Shadow override (default true for cards/frames, false for buttons). */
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
  /** Outer box of the component (and inner content box for browser/phone frames). */
  bounds: { x: number; y: number; width: number; height: number };
  inner?: { x: number; y: number; width: number; height: number };
}

const INK = '#1c1c1b';
const PAPER = '#f7f6f2';
const DARK = '#242423';
const AMBER = '#D9A441';

interface Ctx {
  page: AgentPage;
  z: number;
  groupId: string;
  push(input: ShapeInput): ShapeHitResult;
}

function makePush(page: AgentPage, zStart: number): { push: (i: ShapeInput) => ShapeHitResult; groupNeeded: string } {
  let z = zStart;
  const push = (input: ShapeInput): ShapeHitResult => {
    const res = buildShapeEntry(page, input, { zIndex: z });
    z += 1;
    page.shapes.push(...res.blocks);
    return res.hit;
  };
  return { push, groupNeeded: '' };
}

function palette(input: ComponentInput) {
  const accent = input.accent ?? AMBER;
  const surface = input.surface ?? PAPER;
  const ink = input.ink ?? INK;
  return { accent, surface, ink };
}

function buttonParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number } {
  const { accent, surface, ink } = palette(input);
  const size = input.size ?? 'md';
  const h = input.height ?? (size === 'sm' ? 36 : size === 'lg' ? 60 : 48);
  const fs = input.fontSize ?? (size === 'sm' ? 14 : size === 'lg' ? 20 : 16);
  const label = input.text ?? 'Button';
  const padX = input.width ? 0 : (size === 'sm' ? 18 : size === 'lg' ? 32 : 24);
  const w = input.width ?? Math.max(96, Math.ceil(label.length * fs * 0.58 + padX * 2));
  const variant = input.variant ?? 'primary';
  const fill = variant === 'primary' ? accent : variant === 'light' ? '#eeeee8' : variant === 'secondary' ? DARK : 'transparent';
  const textColor = variant === 'primary' || variant === 'light' ? ink : '#eeeee8';
  const stroke = variant === 'secondary' || variant === 'ghost' ? 'rgba(238,238,232,0.45)' : 'transparent';
  const hit = c.push({
    kind: 'rect', x: input.x, y: input.y, width: w, height: h,
    fill, fillOpacity: fill === 'transparent' ? 0 : 1,
    stroke, strokeWidth: 1.5, cornerRadius: input.radius ?? Math.min(14, h / 2.4),
    text: label, fontSize: fs, fontWeight: 600, textColor,
    opacity: input.disabled ? 0.4 : 1,
    link: input.link,
    shadow: input.shadow ?? false,
  });
  ids.push(hit.id, ...(hit.labelId ? [hit.labelId] : []));
  return { width: w, height: h };
}

function inputParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number } {
  const { surface, ink } = palette(input);
  const h = input.height ?? 52;
  const w = input.width ?? 320;
  const dark = input.variant === 'dark';
  const hit = c.push({
    kind: 'rect', x: input.x, y: input.y, width: w, height: h,
    fill: dark ? DARK : surface, fillOpacity: 1,
    stroke: dark ? 'rgba(238,238,232,0.2)' : 'rgba(28,28,27,0.18)', strokeWidth: 1.5,
    cornerRadius: input.radius ?? 12,
    text: input.text ?? 'Placeholder', fontSize: input.fontSize ?? 16,
    textAlign: 'left', verticalAlign: 'middle',
    textColor: input.text ? (dark ? 'rgba(238,238,232,0.92)' : 'rgba(28,28,27,0.85)') : dark ? 'rgba(238,238,232,0.45)' : 'rgba(28,28,27,0.45)',
    link: input.link, shadow: input.shadow ?? false,
    opacity: input.disabled ? 0.45 : 1,
  });
  ids.push(hit.id, ...(hit.labelId ? [hit.labelId] : []));
  void ink;
  return { width: w, height: h };
}

function cardParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number } {
  const { surface, ink } = palette(input);
  const dark = input.variant === 'dark';
  const w = input.width ?? 360;
  const h = input.height ?? 220;
  const hit = c.push({
    kind: 'rect', x: input.x, y: input.y, width: w, height: h,
    fill: dark ? DARK : surface, fillOpacity: 1,
    stroke: dark ? 'rgba(238,238,232,0.14)' : 'rgba(28,28,27,0.08)', strokeWidth: 1.5,
    cornerRadius: input.radius ?? 20,
    text: input.text, fontSize: input.fontSize ?? 24, fontWeight: 600,
    textAlign: 'left', verticalAlign: 'top', textColor: dark ? '#eeeee8' : ink,
    link: input.link, shadow: input.shadow ?? true,
  });
  ids.push(hit.id, ...(hit.labelId ? [hit.labelId] : []));
  return { width: w, height: h };
}

function navbarParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number } {
  const { accent, surface, ink } = palette(input);
  const dark = input.variant !== 'light';
  const w = input.width ?? 1200;
  const h = input.height ?? 68;
  const items = input.items?.length ? input.items : ['Product', 'Pricing', 'Docs'];
  const brand = input.text ?? 'Brand';
  const bg = dark ? '#161615' : surface;
  const text = dark ? '#eeeee8' : ink;
  const bar = c.push({
    kind: 'rect', x: input.x, y: input.y, width: w, height: h,
    fill: bg, fillOpacity: 1, stroke: dark ? 'rgba(238,238,232,0.12)' : 'rgba(28,28,27,0.1)', strokeWidth: 1.5,
    cornerRadius: input.radius ?? 0, shadow: input.shadow ?? false,
  });
  ids.push(bar.id);
  // brand mark + name
  const mark = c.push({ kind: 'rect', x: input.x + 28, y: input.y + (h - 28) / 2, width: 28, height: 28, fill: accent, fillOpacity: 1, stroke: 'transparent', cornerRadius: 8, gradient: input.accent ? undefined : { from: accent, to: '#F2C36B', angle: 135 } });
  ids.push(mark.id);
  const brandHit = c.push({ type: 'text', x: input.x + 66, y: input.y + (h - 22) / 2, text: brand, fontSize: 19, fontWeight: 700, textColor: text, letterSpacing: -0.2 });
  ids.push(brandHit.id);
  // nav items (right-aligned group ending before an optional CTA)
  const ctaW = 112;
  let nx = input.x + w - 32 - ctaW - 24 - items.length * 78;
  for (const it of items) {
    const th = c.push({ type: 'text', x: nx, y: input.y + (h - 18) / 2, text: it, fontSize: 15, fontWeight: 500, textColor: dark ? 'rgba(238,238,232,0.72)' : 'rgba(28,28,27,0.72)' });
    ids.push(th.id);
    nx += 78;
  }
  const cta = buttonParts(c, { type: 'button', x: input.x + w - 32 - ctaW, y: input.y + (h - 38) / 2, width: ctaW, height: 38, text: 'Get started', size: 'sm', variant: 'primary', accent: input.accent, link: input.link }, ids);
  void cta;
  return { width: w, height: h };
}

function browserParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number; inner: { x: number; y: number; width: number; height: number } } {
  const { surface } = palette(input);
  const dark = input.variant === 'dark';
  const w = input.width ?? 1280;
  const h = input.height ?? 800;
  const chrome = 48;
  const frame = c.push({
    kind: 'rect', x: input.x, y: input.y, width: w, height: h,
    fill: dark ? '#1b1b1a' : surface, fillOpacity: 1,
    stroke: dark ? 'rgba(238,238,232,0.16)' : 'rgba(28,28,27,0.12)', strokeWidth: 1.5,
    cornerRadius: input.radius ?? 18, shadow: input.shadow ?? true,
  });
  ids.push(frame.id);
  const bar = c.push({ kind: 'rect', x: input.x + 1, y: input.y + 1, width: w - 2, height: chrome, fill: dark ? '#262625' : '#ecebe6', fillOpacity: 1, stroke: 'transparent', cornerRadius: 0 });
  ids.push(bar.id);
  const dotColors = ['#ef6a5f', '#f5bf4f', '#62c554'];
  dotColors.forEach((col, i) => {
    const d = c.push({ kind: 'ellipse', x: input.x + 20 + i * 20, y: input.y + chrome / 2 - 6, width: 12, height: 12, fill: col, fillOpacity: 1, stroke: 'transparent' });
    ids.push(d.id);
  });
  const urlW = Math.min(420, Math.max(220, Math.floor(w * 0.34)));
  const url = c.push({ kind: 'rect', x: input.x + Math.floor((w - urlW) / 2), y: input.y + chrome / 2 - 14, width: urlW, height: 28, fill: dark ? '#161615' : '#f7f6f2', fillOpacity: 1, stroke: 'transparent', cornerRadius: 14, text: input.text ?? 'https://flowr.local', fontSize: 13, textAlign: 'center', textColor: dark ? 'rgba(238,238,232,0.55)' : 'rgba(28,28,27,0.55)' });
  ids.push(url.id, ...(url.labelId ? [url.labelId] : []));
  return { width: w, height: h, inner: { x: input.x + 1, y: input.y + chrome + 1, width: w - 2, height: h - chrome - 2 } };
}

function phoneParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number; inner: { x: number; y: number; width: number; height: number } } {
  const { surface } = palette(input);
  const dark = input.variant === 'dark';
  const w = input.width ?? 390;
  const h = input.height ?? 844;
  const bezel = 10;
  const body = c.push({
    kind: 'rect', x: input.x, y: input.y, width: w, height: h,
    fill: dark ? '#0f0f0e' : '#171716', fillOpacity: 1,
    stroke: dark ? 'rgba(238,238,232,0.2)' : 'rgba(238,238,232,0.22)', strokeWidth: 2,
    cornerRadius: input.radius ?? 46, shadow: input.shadow ?? true,
  });
  ids.push(body.id);
  const screen = c.push({ kind: 'rect', x: input.x + bezel, y: input.y + bezel, width: w - bezel * 2, height: h - bezel * 2, fill: dark ? '#141413' : surface, fillOpacity: 1, stroke: 'transparent', cornerRadius: Math.max(0, (input.radius ?? 46) - bezel) });
  ids.push(screen.id);
  // dynamic-island notch
  const notchW = 108;
  const notch = c.push({ kind: 'pill', x: input.x + Math.floor((w - notchW) / 2), y: input.y + bezel + 12, width: notchW, height: 30, fill: '#0b0b0a', fillOpacity: 1, stroke: 'transparent' });
  ids.push(notch.id);
  // status time + battery hint
  const time = c.push({ type: 'text', x: input.x + 34, y: input.y + bezel + 18, text: input.text ?? '9:41', fontSize: 15, fontWeight: 600, textColor: dark ? '#eeeee8' : INK });
  ids.push(time.id);
  return { width: w, height: h, inner: { x: input.x + bezel + 18, y: input.y + bezel + 62, width: w - (bezel + 18) * 2, height: h - bezel * 2 - 96 } };
}

function toggleParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number } {
  const { accent } = palette(input);
  const on = input.variant !== 'secondary';
  const w = input.width ?? 52;
  const h = input.height ?? 30;
  const track = c.push({ kind: 'pill', x: input.x, y: input.y, width: w, height: h, fill: on ? accent : 'rgba(233,233,226,0.22)', fillOpacity: 1, stroke: 'transparent' });
  ids.push(track.id);
  const knob = c.push({ kind: 'ellipse', x: on ? input.x + w - h + 3 : input.x + 3, y: input.y + 3, width: h - 6, height: h - 6, fill: '#f7f6f2', fillOpacity: 1, stroke: 'transparent', shadow: { x: 0, y: 1, blur: 6, color: 'rgba(0,0,0,0.35)' } });
  ids.push(knob.id);
  if (input.text?.trim()) {
    const lbl = c.push({ type: 'text', x: input.x + w + 12, y: input.y + (h - 20) / 2, text: input.text, fontSize: 16, textColor: 'var(--bone-90)' });
    ids.push(lbl.id);
  }
  return { width: w + (input.text ? 12 + input.text.length * 9 : 0), height: h };
}

function avatarParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number } {
  const { accent, ink } = palette(input);
  const d = input.width ?? 44;
  const h = input.height ?? d;
  const initials = (input.text ?? 'FL').slice(0, 3).toUpperCase();
  const hit = c.push({ kind: 'ellipse', x: input.x, y: input.y, width: d, height: h, fill: input.surface ?? accent, fillOpacity: 1, stroke: 'transparent', text: initials, fontSize: input.fontSize ?? Math.round(Math.min(d, h) * 0.38), fontWeight: 700, textColor: ink, link: input.link });
  ids.push(hit.id, ...(hit.labelId ? [hit.labelId] : []));
  return { width: d, height: h };
}

function chipParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number } {
  const label = input.text ?? 'Chip';
  const fs = input.fontSize ?? 14;
  const h = input.height ?? (input.size === 'sm' ? 28 : 32);
  const w = input.width ?? Math.ceil(label.length * fs * 0.58 + 28);
  const variant = input.variant ?? 'light';
  const fill = variant === 'primary' ? (input.accent ?? AMBER) : variant === 'dark' ? 'rgba(238,238,232,0.12)' : variant === 'ghost' ? 'transparent' : 'rgba(28,28,27,0.08)';
  const color = variant === 'primary' ? INK : variant === 'dark' || variant === 'ghost' ? '#eeeee8' : INK;
  const hit = c.push({ kind: 'pill', x: input.x, y: input.y, width: w, height: h, fill, fillOpacity: 1, stroke: variant === 'ghost' ? 'rgba(238,238,232,0.4)' : 'transparent', strokeWidth: 1.5, text: label, fontSize: fs, fontWeight: 600, textColor: color, link: input.link });
  ids.push(hit.id, ...(hit.labelId ? [hit.labelId] : []));
  return { width: w, height: h };
}

function tabsParts(c: Ctx, input: ComponentInput, ids: string[]): { width: number; height: number } {
  const { accent, ink } = palette(input);
  const items = input.items?.length ? input.items : ['Overview', 'Price', 'Reviews'];
  const active = Math.max(0, Math.min(items.length - 1, input.active ?? 0));
  const fs = input.fontSize ?? 15;
  const w = input.width ?? items.reduce((s, t) => s + Math.ceil(t.length * fs * 0.58 + 28), 0) + 8;
  const h = input.height ?? 44;
  const track = c.push({ kind: 'rect', x: input.x, y: input.y, width: w, height: h, fill: input.surface ?? 'rgba(28,28,27,0.06)', fillOpacity: 1, stroke: 'transparent', cornerRadius: input.radius ?? 12 });
  ids.push(track.id);
  const cell = w / items.length;
  const pill = c.push({ kind: 'rect', x: input.x + 4 + active * ((w - 8) / items.length), y: input.y + 4, width: (w - 8) / items.length, height: h - 8, fill: input.variant === 'dark' ? '#eeeee8' : PAPER, fillOpacity: 1, stroke: 'transparent', cornerRadius: Math.max(0, (input.radius ?? 12) - 4), shadow: { x: 0, y: 2, blur: 6, color: 'rgba(0,0,0,0.18)' } });
  ids.push(pill.id);
  items.forEach((label, i) => {
    const t = c.push({ type: 'text', x: input.x + i * cell, y: input.y + (h - 18) / 2, width: cell, text: label, fontSize: fs, fontWeight: i === active ? 600 : 500, textColor: i === active ? (input.variant === 'dark' ? INK : ink) : 'rgba(238,238,232,0.6)', textAlign: 'center' });
    ids.push(t.id);
  });
  void accent;
  return { width: w, height: h };
}

/** Build one UI-kit component on the page (pure). Throws on unknown type / bad input. */
export function buildComponent(page: AgentPage, input: ComponentInput): ComponentResult {
  if (!COMPONENT_TYPES.includes(input.type)) throw new Error(`Unknown component "${String(input.type)}" — one of: ${COMPONENT_TYPES.join(', ')}.`);
  if (typeof input.x !== 'number' || typeof input.y !== 'number') throw new Error('Component needs numeric x and y.');
  const groupId = agentId('g');
  const { push } = makePush(page, nextZ(page));
  const ids: string[] = [];
  const ctx: Ctx = { page, z: nextZ(page), groupId, push };
  // Everything a component adds is stamped with the shared groupId afterwards.
  const before = page.shapes.length;
  let size: { width: number; height: number };
  let inner: ComponentResult['inner'];
  switch (input.type) {
    case 'button': size = buttonParts(ctx, input, ids); break;
    case 'input': size = inputParts(ctx, input, ids); break;
    case 'card': size = cardParts(ctx, input, ids); break;
    case 'navbar': size = navbarParts(ctx, input, ids); break;
    case 'browser': { const r = browserParts(ctx, input, ids); size = r; inner = r.inner; break; }
    case 'phone': { const r = phoneParts(ctx, input, ids); size = r; inner = r.inner; break; }
    case 'toggle': size = toggleParts(ctx, input, ids); break;
    case 'avatar': size = avatarParts(ctx, input, ids); break;
    case 'chip': size = chipParts(ctx, input, ids); break;
    case 'tabs': size = tabsParts(ctx, input, ids); break;
    default: throw new Error(`Unknown component type "${String(input.type)}".`);
  }
  for (const b of page.shapes.slice(before)) {
    const blk = b as EditorBlock & { groupId?: string; containerId?: string };
    if (ids.includes(blk.id) || (blk.containerId && ids.includes(blk.containerId))) blk.groupId = groupId;
  }
  return { type: input.type, key: input.key, ids, groupId, bounds: { x: input.x, y: input.y, width: size.width, height: size.height }, ...(inner ? { inner } : {}) };
}
