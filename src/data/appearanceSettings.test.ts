import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACCENT_COLORS, applyAppearance, hexToRgb, normalizeAppearance, themeToStored } from './appearanceSettings';

function fakeDocument() {
  const props = new Map<string, string>();
  const attrs = new Map<string, string>();
  const root = {
    style: {
      setProperty: (k: string, v: string) => void props.set(k, v),
      removeProperty: (k: string) => void props.delete(k),
    },
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
  };
  return { doc: { documentElement: root }, props, attrs };
}

describe('appearance settings', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('normalizes unknown values back to defaults', () => {
    expect(normalizeAppearance(undefined)).toEqual({
      theme: 'dark',
      accent: 'blue',
      font: 'sans',
      sidebar_density: 'comfortable',
      reduce_motion: false,
    });
    expect(normalizeAppearance({ theme: 'sepia' as never, accent: 'teal' as never, font: 'mono' as never, sidebar_density: 'wide' as never })).toEqual({
      theme: 'dark',
      accent: 'blue',
      font: 'sans',
      sidebar_density: 'comfortable',
      reduce_motion: false,
    });
    expect(normalizeAppearance({ theme: 'auto', accent: 'violet', font: 'serif', sidebar_density: 'compact', reduce_motion: true })).toEqual({
      theme: 'auto',
      accent: 'violet',
      font: 'serif',
      sidebar_density: 'compact',
      reduce_motion: true,
    });
  });

  it('maps auto to the theme provider system value', () => {
    expect(themeToStored('auto')).toBe('system');
    expect(themeToStored('dark')).toBe('dark');
    expect(themeToStored('light')).toBe('light');
  });

  it('converts accent hex colours to rgb triples', () => {
    expect(hexToRgb(ACCENT_COLORS.blue)).toBe('42, 120, 214');
    expect(hexToRgb(ACCENT_COLORS.red)).toBe('204, 57, 37');
    expect(hexToRgb('bad')).toBe('42, 120, 214');
  });

  it('applies accent, font, density and reduce motion to the root element', () => {
    const { doc, props, attrs } = fakeDocument();
    vi.stubGlobal('document', doc);

    applyAppearance({ theme: 'dark', accent: 'violet', font: 'serif', sidebar_density: 'compact', reduce_motion: true });
    expect(props.get('--brand-blue')).toBe(ACCENT_COLORS.violet);
    expect(props.get('--brand-blue-rgb')).toBe(hexToRgb(ACCENT_COLORS.violet));
    expect(props.get('--font-sans')).toBe('var(--font-display)');
    expect(attrs.get('data-accent')).toBe('violet');
    expect(attrs.get('data-sidebar-density')).toBe('compact');
    expect(attrs.get('data-reduce-motion')).toBe('true');

    applyAppearance({ theme: 'dark', accent: 'blue', font: 'sans', sidebar_density: 'comfortable', reduce_motion: false });
    expect(props.get('--brand-blue')).toBe(ACCENT_COLORS.blue);
    expect(props.has('--font-sans')).toBe(false);
    expect(attrs.get('data-sidebar-density')).toBe('comfortable');
    expect(attrs.get('data-reduce-motion')).toBe('false');
  });
});
