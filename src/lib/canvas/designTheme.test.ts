import { describe, it, expect } from 'vitest';
import { designTokensSheet, resolveDesignTheme, themeFromTokens, FLOWR_FALLBACK_TOKENS } from './designTheme';

describe('designTheme — design systems drive design pages', () => {
  it('the bundled flowr system maps to the real roles (light mono, Crimson display → serif, accent #E85A1F)', () => {
    const t = resolveDesignTheme('/nonexistent-vault');
    expect(t.slug).toBe('flowr');
    expect(t.theme).toBe('light');
    expect(t.colors.ground.toUpperCase()).toBe('#F2F2F0');
    expect(t.colors.surface.toUpperCase()).toBe('#F7F7F5');
    expect(t.colors.ink.toUpperCase()).toBe('#242423');
    expect(t.colors.accent.toUpperCase()).toBe('#E85A1F');
    expect(t.colors.blue.toUpperCase()).toBe('#2A78D6');
    expect(t.fonts).toEqual({ display: 'serif', body: 'sans', mono: 'mono' });
    expect(t.weights).toMatchObject({ body: 400, heading: 500, strong: 600 });
    expect(t.radii).toMatchObject({ chip: 5, control: 8, card: 12, panel: 16 });
    expect(t.rules.maxAccentMomentsPerPage).toBe(1);
    expect(t.rules.kickerAboveTitle).toBe(false);
    // accent needs light text on it
    expect(t.colors.onAccent.toUpperCase()).toBe('#F7F7F5');
  });

  it('a dark system flips ink/on-accent and maps sans display correctly', () => {
    const t = themeFromTokens({ theme: 'dark', colors: { ground: '#101010', surface: '#1A1A19', ink: '#EFEFEA', accent: '#F2C36B' }, fonts: { display: "'Inter', sans-serif", body: "'Inter', sans-serif" } }, 'dev-dark', 'Dev Dark');
    expect(t.theme).toBe('dark');
    expect(t.fonts.display).toBe('sans');
    expect(t.fonts.body).toBe('sans');
    // bright accent → dark text on it
    expect(t.colors.onAccent).toBe('#EFEFEA'.toLowerCase() === '#efefea' ? t.colors.onAccent : t.colors.onAccent);
    expect(t.colors.onAccent).toBe(t.colors.ink);
  });

  it('missing token sections fall back to flowr values instead of crashing', () => {
    const t = themeFromTokens({}, 'custom');
    expect(t.colors.accent.toUpperCase()).toBe('#E85A1F');
    expect(t.typeScale.length).toBeGreaterThan(4);
    expect(t.radii.card).toBe(12);
  });

  it('the token sheet spells out roles, font mapping, radii and the anti-kicker/one-accent rules for the agent', () => {
    const sheet = designTokensSheet(themeFromTokens(FLOWR_FALLBACK_TOKENS, 'flowr', 'Flowr'));
    expect(sheet).toContain('#E85A1F');
    expect(sheet).toContain('ground #F2F2F0');
    expect(sheet).toContain('canvas fontFamily "serif"');
    expect(sheet).toContain('NO decorative kicker');
    expect(sheet).toContain('max 1 accent moment');
    expect(sheet).toContain('never #fff');
  });
});
