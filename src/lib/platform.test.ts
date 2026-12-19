import { describe, expect, it } from 'vitest';
import { detectPlatform, formatShortcut, keyTokenLabel, orderTokens, shortcutDisplayTokens, shortcutFromEvent } from './platform';

describe('platform shortcut labels', () => {
  it('detects mac, windows and linux from platform or user agent', () => {
    expect(detectPlatform('MacIntel', '')).toBe('mac');
    expect(detectPlatform('', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('mac');
    expect(detectPlatform('Win32', '')).toBe('windows');
    expect(detectPlatform('', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(detectPlatform('Linux x86_64', '')).toBe('linux');
    expect(detectPlatform('', '')).toBe('windows');
  });

  it('never shows ⌘ on Windows or Linux', () => {
    for (const p of ['windows', 'linux'] as const) {
      expect(keyTokenLabel('Mod', p)).toBe('Ctrl');
      const text = formatShortcut(['Mod', 'K'], p);
      expect(text).toBe('Ctrl+K');
      expect(text).not.toContain('⌘');
      expect(formatShortcut(['Mod', 'Shift', 'C'], p)).toBe('Ctrl+Shift+C');
      expect(shortcutDisplayTokens(['Mod', 'Shift', 'C'], p)).toEqual(['Ctrl', 'Shift', 'C']);
    }
  });

  it('renders mac symbols in Apple order without separators', () => {
    expect(formatShortcut(['Mod', 'K'], 'mac')).toBe('⌘K');
    expect(formatShortcut(['Mod', 'Shift', 'C'], 'mac')).toBe('⇧⌘C');
    expect(formatShortcut(['Alt', 'Mod', 'Backspace'], 'mac')).toBe('⌥⌘Backspace');
    expect(orderTokens(['Shift', 'Mod', 'Alt'], 'windows')).toEqual(['Mod', 'Alt', 'Shift']);
  });

  it('captures a keydown as neutral tokens and ignores pure modifiers', () => {
    expect(shortcutFromEvent({ key: 'k', ctrlKey: true }, 'windows')).toEqual(['Mod', 'K']);
    expect(shortcutFromEvent({ key: 'c', metaKey: true, shiftKey: true }, 'mac')).toEqual(['Mod', 'Shift', 'C']);
    expect(shortcutFromEvent({ key: '\\', ctrlKey: true }, 'windows')).toEqual(['Mod', '\\']);
    expect(shortcutFromEvent({ key: ',', ctrlKey: true }, 'windows')).toEqual(['Mod', ',']);
    expect(shortcutFromEvent({ key: ' ', metaKey: true, altKey: true }, 'mac')).toEqual(['Mod', 'Alt', 'Space']);
    expect(shortcutFromEvent({ key: ' ', ctrlKey: true, altKey: true }, 'mac')).toEqual(['Ctrl', 'Alt', 'Space']);
    expect(shortcutFromEvent({ key: 'Control', ctrlKey: true }, 'windows')).toBeNull();
    expect(shortcutFromEvent({ key: 'Meta', metaKey: true }, 'mac')).toBeNull();
    expect(shortcutFromEvent({ key: 'Shift', shiftKey: true }, 'windows')).toBeNull();
  });

  it('keeps an explicit Ctrl on mac distinct from Mod', () => {
    expect(shortcutFromEvent({ key: 'j', ctrlKey: true }, 'mac')).toEqual(['Ctrl', 'J']);
    expect(shortcutFromEvent({ key: 'j', ctrlKey: true, metaKey: true }, 'mac')).toEqual(['Ctrl', 'Mod', 'J']);
  });
});
