import { describe, expect, it } from 'vitest';
import { clampZoom, ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN, ZOOM_STOPS, zoomForEvent } from './zoom';

describe('interface zoom', () => {
  it('offers 90–110 in steps of 5', () => {
    expect(ZOOM_MIN).toBe(90);
    expect(ZOOM_MAX).toBe(110);
    expect(ZOOM_DEFAULT).toBe(100);
    expect(ZOOM_STOPS).toEqual([90, 95, 100, 105, 110]);
  });

  it('clamps to the range and rounds to the nearest step', () => {
    expect(clampZoom(100)).toBe(100);
    expect(clampZoom(70)).toBe(90);
    expect(clampZoom(200)).toBe(110);
    expect(clampZoom(112)).toBe(110);
    expect(clampZoom(113)).toBe(110);
    expect(clampZoom(NaN)).toBe(100);
    expect(clampZoom(undefined)).toBe(100);
    expect(clampZoom('110' as unknown)).toBe(100);
  });

  it('Ctrl/Cmd = or + steps up, − steps down, 0 resets to 100', () => {
    expect(zoomForEvent({ key: '=', ctrlKey: true }, 100)).toBe(105);
    expect(zoomForEvent({ key: '+', ctrlKey: true }, 100)).toBe(105);
    expect(zoomForEvent({ key: '=', metaKey: true }, 105)).toBe(110);
    expect(zoomForEvent({ key: '=', ctrlKey: true }, 110)).toBe(110);
    expect(zoomForEvent({ key: '-', ctrlKey: true }, 100)).toBe(95);
    expect(zoomForEvent({ key: '_', ctrlKey: true }, 95)).toBe(90);
    expect(zoomForEvent({ key: '-', metaKey: true }, 90)).toBe(90);
    expect(zoomForEvent({ key: '0', ctrlKey: true }, 105)).toBe(100);
  });

  it('ignores plain keys, Alt combos and other modified keys', () => {
    expect(zoomForEvent({ key: '=', ctrlKey: false }, 100)).toBeNull();
    expect(zoomForEvent({ key: '-', metaKey: true, altKey: true }, 100)).toBeNull();
    expect(zoomForEvent({ key: 'a', ctrlKey: true }, 100)).toBeNull();
    expect(zoomForEvent({ key: '1', ctrlKey: true }, 100)).toBeNull();
  });
});
