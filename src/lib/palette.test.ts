import { describe, expect, it } from 'vitest';
import { MEMORY_GROUP_SWATCHES, TAG_SWATCHES, TONES } from './palette';

describe('app palette', () => {
  it('keeps the locked semantic hexes', () => {
    expect(TONES).toMatchObject({
      blue: '#2A78D6', amber: '#D9A441', red: '#913021', redDeep: '#5A2821', redBright: '#E5484D',
      green: '#22C55E', purple: '#8B5CF6', cyan: '#06B6D4', pink: '#EC4899',
      orange: '#F97316', gray: '#7C8597',
    });
  });
  it('uses unique swatches for tags and memory groups', () => {
    expect(new Set(TAG_SWATCHES).size).toBe(TAG_SWATCHES.length);
    expect(new Set(MEMORY_GROUP_SWATCHES).size).toBe(MEMORY_GROUP_SWATCHES.length);
    for (const c of [...TAG_SWATCHES, ...MEMORY_GROUP_SWATCHES]) expect(Object.values(TONES)).toContain(c);
  });
});
