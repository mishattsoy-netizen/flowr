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
      sidebar_colored_icons: true,
      interface_zoom: 100,
    });
    expect(normalizeAppearance({ theme: 'sepia' as never, accent: 'teal' as never, font: 'mono' as never, sidebar_density: 'wide' as never })).toEqual({
      theme: 'dark',
      accent: 'blue',
      font: 'sans',
      sidebar_density: 'comfortable',
      reduce_motion: false,
      sidebar_colored_icons: true,
      interface_zoom: 100,
    });
    expect(normalizeAppearance({ theme: 'auto', accent: 'violet', font: 'serif', sidebar_density: 'compact', reduce_motion: true, sidebar_colored_icons: false, interface_zoom: 105 })).toEqual({
      theme: 'auto',
      accent: 'violet',
      font: 'serif',
      sidebar_density: 'compact',
      reduce_motion: true,
      sidebar_colored_icons: false,
      interface_zoom: 105,
    });
    expect(normalizeAppearance({ interface_zoom: 999 }).interface_zoom).toBe(110);
    expect(normalizeAppearance({ interface_zoom: 10 }).interface_zoom).toBe(90);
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
    const setZoom = vi.fn(async (pct: number) => pct);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', { flowrDesktop: { setZoom } });

    applyAppearance({ theme: 'dark', accent: 'violet', font: 'serif', sidebar_density: 'compact', reduce_motion: true, sidebar_colored_icons: false, interface_zoom: 105 });
    expect(props.get('--brand-blue')).toBe(ACCENT_COLORS.violet);
    expect(props.get('--brand-blue-rgb')).toBe(hexToRgb(ACCENT_COLORS.violet));
    // Chat font is an attribute (only the AI's chat replies change), not an app-wide --font-sans swap.
    expect(props.has('--font-sans')).toBe(false);
    expect(attrs.get('data-chat-font')).toBe('serif');
    expect(attrs.get('data-accent')).toBe('violet');
    expect(attrs.get('data-sidebar-density')).toBe('compact');
    expect(attrs.get('data-reduce-motion')).toBe('true');
    expect(attrs.get('data-sidebar-colored-icons')).toBe('false');
    expect(attrs.get('data-interface-zoom')).toBe('105');
    // Real Electron zoom: the bridge receives the percent.
    expect(setZoom).toHaveBeenCalledWith(105);

    applyAppearance({ theme: 'dark', accent: 'blue', font: 'sans', sidebar_density: 'comfortable', reduce_motion: false, sidebar_colored_icons: true, interface_zoom: 100 });
    expect(props.get('--brand-blue')).toBe(ACCENT_COLORS.blue);
    expect(attrs.get('data-chat-font')).toBe('sans');
    expect(attrs.get('data-sidebar-density')).toBe('comfortable');
    expect(attrs.get('data-reduce-motion')).toBe('false');
    expect(attrs.get('data-sidebar-colored-icons')).toBe('true');
    expect(setZoom).toHaveBeenLastCalledWith(100);

    // Same zoom again → no extra IPC call.
    const calls = setZoom.mock.calls.length;
    applyAppearance({ theme: 'dark', accent: 'blue', font: 'sans', sidebar_density: 'comfortable', reduce_motion: false, sidebar_colored_icons: true, interface_zoom: 100 });
    expect(setZoom.mock.calls.length).toBe(calls);
  });

  it('still applies without the desktop bridge (web preview)', () => {
    const { doc, attrs } = fakeDocument();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', {});
    applyAppearance({ theme: 'dark', accent: 'blue', font: 'sans', sidebar_density: 'compact', reduce_motion: false, sidebar_colored_icons: true, interface_zoom: 110 });
    expect(attrs.get('data-interface-zoom')).toBe('110');
    expect(attrs.get('data-sidebar-density')).toBe('compact');
  });
});
