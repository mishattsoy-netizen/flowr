import { describe, it, expect } from 'vitest';
import { designTokensSheet, resolveDesignTheme, themeFromTokens, FLOWR_FALLBACK_TOKENS } from './designTheme';

describe('designTheme — the app-derived design system drives design pages', () => {
  it('flowr is the running Flowr app (dark): #141413 ground, bone ink, Libertinus serif display, blue actions, orange rare accent', () => {
    const t = resolveDesignTheme('/nonexistent-vault');
    expect(t.slug).toBe('flowr');
    expect(t.theme).toBe('dark');
    expect(t.colors.ground.toUpperCase()).toBe('#141413');
    expect(t.colors.surface.toUpperCase()).toBe('#181817');
    expect(t.colors.ink.toUpperCase()).toBe('#EEEEE8');
    expect(t.colors.blue.toUpperCase()).toBe('#2A78D6');
    expect(t.colors.accent.toUpperCase()).toBe('#E48921');
    expect(t.colors.onAccent.toUpperCase()).toBe('#242423');
    expect(t.colors.onBlue.toUpperCase()).toBe('#FFFFFF');
    expect(t.fonts).toEqual({ display: 'serif', body: 'sans', mono: 'mono' });
    expect(t.fontStacks.display).toContain('Libertinus Serif');
    expect(t.weights).toMatchObject({ body: 400, medium: 500, heading: 400, strong: 600 });
    expect(t.radii).toMatchObject({ chip: 6, control: 8, strip: 10, card: 12, sheet: 24 });
    expect(t.rules.maxAccentMomentsPerPage).toBe(1);
    expect(t.rules.kickerAboveTitle).toBe(false);
    expect(t.rules.actions).toContain('brand-blue');
  });

  it('a dark system with a bright accent picks dark on-accent text and maps a sans display stack to sans', () => {
    const t = themeFromTokens({ theme: 'dark', colors: { ground: '#101010', surface: '#1A1A19', ink: '#EFEFEA', accent: '#F2C36B' }, fonts: { display: "'Inter', sans-serif", body: "'Inter', sans-serif" } }, 'dev-dark', 'Dev Dark');
    expect(t.theme).toBe('dark');
    expect(t.fonts.display).toBe('sans');
    expect(t.fonts.body).toBe('sans');
    expect(t.colors.onAccent).toBe(t.colors.ink);
  });

  it('missing token sections fall back to the flowr defaults instead of crashing', () => {
    const t = themeFromTokens({}, 'custom');
    expect(t.colors.accent.toUpperCase()).toBe('#E48921');
    expect(t.typeScale.length).toBeGreaterThan(4);
    expect(t.radii.card).toBe(12);
  });

  it('the token sheet states the app rules the agent must follow (blue actions, DM Sans bodies, serif headings only, no all-caps)', () => {
    const sheet = designTokensSheet(themeFromTokens(FLOWR_FALLBACK_TOKENS, 'flowr', 'Flowr'));
    expect(sheet).toContain('#2A78D6');
    expect(sheet).toContain('ground #141413');
    expect(sheet).toContain('brand-blue');
    expect(sheet).toContain('Libertinus Serif');
    expect(sheet).toContain('DM Sans');
    expect(sheet).toContain('NO decorative kicker');
    expect(sheet).toContain('max 1 accent moment');
    expect(sheet).toContain('never ALL CAPS');
    expect(sheet).toContain('NO stroke');
  });
});
