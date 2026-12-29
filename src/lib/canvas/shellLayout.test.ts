import { describe, it, expect } from 'vitest';
import { SHELL_BREAKPOINTS, railPlacement, shellModeForWidth, shouldAutoCollapse } from './shellLayout';
import { RAILS } from './editor/editorStore';

describe('canvas shell layout (S2)', () => {
  it('derives the mode from the canvas column width, not the window', () => {
    expect(shellModeForWidth(1440)).toBe('wide');
    expect(shellModeForWidth(SHELL_BREAKPOINTS.wide)).toBe('wide');
    expect(shellModeForWidth(1099)).toBe('medium');
    expect(shellModeForWidth(SHELL_BREAKPOINTS.medium)).toBe('medium');
    expect(shellModeForWidth(799)).toBe('narrow');
    expect(shellModeForWidth(600)).toBe('narrow');
    expect(shellModeForWidth(0)).toBe('narrow');
  });

  it('collapsed rails are always an inline 40px strip (never an overlay), in every mode', () => {
    for (const mode of ['wide', 'medium', 'narrow'] as const) {
      expect(railPlacement(mode, true, 300, false)).toEqual({ visible: true, overlay: false, width: RAILS.strip });
    }
  });

  it('opened rails are docked in wide/medium and overlay drawers in narrow', () => {
    expect(railPlacement('wide', false, 240, false)).toEqual({ visible: true, overlay: false, width: 240 });
    expect(railPlacement('medium', false, 280, false)).toEqual({ visible: true, overlay: false, width: 280 });
    expect(railPlacement('narrow', false, 280, false)).toEqual({ visible: true, overlay: true, width: 280 });
  });

  it('focus mode hides both rails completely', () => {
    expect(railPlacement('wide', false, 240, true)).toEqual({ visible: false, overlay: false, width: 0 });
    expect(railPlacement('wide', true, 240, true)).toEqual({ visible: false, overlay: false, width: 0 });
  });

  it('auto-collapses only when the container shrinks across a breakpoint', () => {
    expect(shouldAutoCollapse('wide', 'wide')).toBe(false);
    expect(shouldAutoCollapse('wide', 'medium')).toBe(true);
    expect(shouldAutoCollapse('wide', 'narrow')).toBe(true);
    expect(shouldAutoCollapse('medium', 'narrow')).toBe(true);
    expect(shouldAutoCollapse('narrow', 'medium')).toBe(false);
    expect(shouldAutoCollapse('medium', 'wide')).toBe(false);
    expect(shouldAutoCollapse('narrow', 'wide')).toBe(false);
  });
});
