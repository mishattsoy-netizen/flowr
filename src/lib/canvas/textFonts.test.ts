import { describe, it, expect } from 'vitest';
import { TEXT_FONTS, TEXT_FONT_CSS, isTextFontFamily, textFontCss } from './textFonts';

describe('text font families (S5)', () => {
  it('offers sans (app font), serif and mono', () => {
    expect(TEXT_FONTS.map(f => f.id)).toEqual(['sans', 'serif', 'mono']);
    expect(TEXT_FONTS.map(f => f.label)).toEqual(['Sans', 'Serif', 'Mono']);
  });

  it('resolves CSS stacks with a safe fallback to the app font', () => {
    expect(textFontCss('sans')).toBe('inherit');
    expect(textFontCss(undefined)).toBe('inherit');
    expect(textFontCss(null)).toBe('inherit');
    expect(textFontCss('nonsense')).toBe('inherit');
    expect(textFontCss('serif')).toContain('Georgia');
    expect(textFontCss('mono')).toContain('monospace');
    expect(Object.keys(TEXT_FONT_CSS).sort()).toEqual(['mono', 'sans', 'serif']);
  });

  it('guards stored family values', () => {
    expect(isTextFontFamily('serif')).toBe(true);
    expect(isTextFontFamily('sans')).toBe(true);
    expect(isTextFontFamily('mono')).toBe(true);
    expect(isTextFontFamily('comic')).toBe(false);
    expect(isTextFontFamily(undefined)).toBe(false);
  });
});
