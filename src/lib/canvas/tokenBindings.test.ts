import { describe, it, expect } from 'vitest';
import tokensJson from '@/lib/design/library/flowr/tokens.json';
import {
  COLOR_TOKENS,
  COLOR_TOKENS_BY_GROUP,
  SHADOW_TOKENS,
  colorToken,
  fontRoleFamily,
  parseCssShadow,
  resolveBlockFontFamily,
  resolveCanvasStyle,
  shadowTokenCss,
  shadowTokenSpec,
} from './tokenBindings';

const COLOR_KEYS = Object.entries((tokensJson as Record<string, unknown>).colors as Record<string, unknown>)
  .filter(([, v]) => typeof v === 'string')
  .map(([k]) => k);

describe('token catalogue (flowr design system)', () => {
  it('exposes every colour token from tokens.json with the same value', () => {
    expect(COLOR_TOKENS.length).toBe(COLOR_KEYS.length);
    expect(COLOR_TOKENS.every((x) => typeof x.value === 'string')).toBe(true);
    for (const t of COLOR_TOKENS) {
      expect(colorToken(t.key)).toBe(t.value);
    }
    expect(colorToken('brand-blue')).toBe('#2A78D6');
    expect(colorToken('ground')).toBe('#141413');
  });

  it('groups cover every token exactly once and are deterministically ordered', () => {
    const flat = COLOR_TOKENS_BY_GROUP.flatMap((g) => g.tokens.map((t) => t.key));
    expect(flat.length).toBe(COLOR_TOKENS.length);
    expect(new Set(flat).size).toBe(flat.length);
    expect(COLOR_TOKENS_BY_GROUP[0].group).toBe('accent');
  });

  it('returns undefined for unknown token keys', () => {
    expect(colorToken('nope')).toBeUndefined();
    expect(colorToken('')).toBeUndefined();
    expect(colorToken(undefined)).toBeUndefined();
  });
});

describe('resolveCanvasStyle', () => {
  it('fillToken wins over a raw fill and carries its own opacity', () => {
    const out = resolveCanvasStyle({ fill: '#111111', fillOpacity: 0.4, fillToken: 'brand-blue' });
    expect(out.fill).toBe('#2A78D6');
    expect(out.fillOpacity).toBe(1);
  });

  it('unknown fillToken falls back to the raw fill', () => {
    const out = resolveCanvasStyle({ fill: '#111111', fillOpacity: 0.4, fillToken: 'missing-token' });
    expect(out.fill).toBe('#111111');
    expect(out.fillOpacity).toBe(0.4);
  });

  it('strokeToken overrides stroke for shapes; textToken drives text ink', () => {
    expect(resolveCanvasStyle({ stroke: '#222222', strokeToken: 'rule-15' }).stroke).toBe(colorToken('rule-15'));
    const text = resolveCanvasStyle({ stroke: '#222222', strokeToken: 'bone-60', textToken: 'ink' }, { text: true });
    expect(text.stroke).toBe(colorToken('ink'));
    // textToken is ignored for shape outlines
    const shape = resolveCanvasStyle({ stroke: '#222222', textToken: 'ink' });
    expect(shape.stroke).toBe('#222222');
  });

  it('does not mutate the input style', () => {
    const ext = { fill: '#111111', fillToken: 'brand-blue' };
    resolveCanvasStyle(ext);
    expect(ext.fill).toBe('#111111');
  });

  it('shadowToken resolves into a spec and none turns shadows off', () => {
    expect(SHADOW_TOKENS.some((t) => t.key === 'menu')).toBe(true);
    expect(parseCssShadow('0 4px 12px rgba(0,0,0,0.30)')).toEqual({ x: 0, y: 4, blur: 12, color: 'rgba(0,0,0,0.30)' });
    expect(shadowTokenSpec('none')).toBe(false);
    expect(shadowTokenSpec('missing')).toBeUndefined();
    expect(resolveCanvasStyle({ shadowToken: 'menu' }).shadow).toEqual({ x: 0, y: 4, blur: 12, color: 'rgba(0,0,0,0.30)' });
    expect(resolveCanvasStyle({ shadow: true, shadowToken: 'none' }).shadow).toBe(false);
    expect(shadowTokenCss('menu')).toContain('rgba(0,0,0');
  });
});

describe('fontRole', () => {
  it('maps design roles to the three canvas families', () => {
    expect(fontRoleFamily('display')).toBe('serif');
    expect(fontRoleFamily('sans')).toBe('sans');
    expect(fontRoleFamily('mono')).toBe('mono');
    expect(fontRoleFamily(undefined)).toBeUndefined();
  });

  it('a bound role wins over the raw fontFamily and falls back when unbound', () => {
    expect(resolveBlockFontFamily({ fontFamily: 'sans', canvasStyleExt: { fontRole: 'display' } })).toBe('serif');
    expect(resolveBlockFontFamily({ fontFamily: 'mono', canvasStyleExt: {} })).toBe('mono');
    expect(resolveBlockFontFamily({ fontFamily: undefined, canvasStyleExt: { fontRole: 'sans' } })).toBe('sans');
  });
});
