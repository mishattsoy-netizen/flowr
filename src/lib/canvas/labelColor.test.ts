import { describe, it, expect } from 'vitest';
import { fillLuminance, isLightFill, labelColorForFill, effectiveLabelColor, LABEL_DARK, LABEL_LIGHT } from './labelColor';

describe('label contrast (bound text vs container fill)', () => {
  it('reads hex luminance for 3 and 6 digit colours', () => {
    expect(fillLuminance('#fff')).toBeCloseTo(1, 5);
    expect(fillLuminance('#000')).toBeCloseTo(0, 5);
    expect(fillLuminance('#e8e8e1')).toBeGreaterThan(0.85);
    expect(fillLuminance('#D9A441')).toBeGreaterThan(0.6);
    expect(fillLuminance('var(--bone-10)')).toBeNull();
    expect(fillLuminance('transparent')).toBeNull();
  });

  it('default shape fill (#e8e8e1) wants dark text; sticky 30% amber keeps light text', () => {
    expect(isLightFill('#e8e8e1')).toBe(true);
    expect(isLightFill('#D9A441', 0.3)).toBe(false);
    expect(isLightFill('#D9A441', 1)).toBe(true);
    expect(isLightFill('transparent')).toBe(false);
    expect(isLightFill(undefined)).toBe(false);
    expect(labelColorForFill('#e8e8e1')).toBe(LABEL_DARK);
    expect(labelColorForFill('#2a2a28')).toBe(LABEL_LIGHT);
    expect(labelColorForFill('#D9A441', 0.3)).toBe(LABEL_LIGHT);
  });

  it('effective render colour flips a DEFAULT light label on a light fill, never an explicit stroke', () => {
    // The regression: white default label on default light shape fill.
    expect(effectiveLabelColor('var(--bone-100)', '#e8e8e1')).toBe(LABEL_DARK);
    expect(effectiveLabelColor(undefined, '#e8e8e1')).toBe(LABEL_DARK);
    // dark fill or arrow chip (no fill) keeps the light default
    expect(effectiveLabelColor('var(--bone-100)', '#242423')).toBe(LABEL_LIGHT);
    expect(effectiveLabelColor('var(--bone-100)', undefined)).toBe(LABEL_LIGHT);
    // an explicit coloured label the user chose is respected
    expect(effectiveLabelColor('#3b82f6', '#e8e8e1')).toBe('#3b82f6');
    expect(effectiveLabelColor('#141413', '#e8e8e1')).toBe('#141413');
  });
});
