import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bindingFor,
  bindingLabel,
  defaultBinding,
  loadShortcutOverrides,
  matchesShortcut,
  saveShortcutOverrides,
  SHORTCUTS_STORAGE_KEY,
} from './shortcuts'

function fakeStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('shortcuts store', () => {
  it('has chat bindings in the catalog defaults', () => {
    expect(defaultBinding('chatPrevPrompt')).toEqual(['Alt', '↑'])
    expect(defaultBinding('chatNextPrompt')).toEqual(['Alt', '↓'])
    expect(defaultBinding('chatFind')).toEqual(['Mod', 'F'])
  })

  it('round-trips overrides through localStorage and sanitizes bad values', () => {
    const storage = fakeStorage()
    vi.stubGlobal('window', { localStorage: storage, dispatchEvent: () => true })
    saveShortcutOverrides({ chatFind: ['Mod', 'Shift', 'F'], bad: [] as unknown as string[] })
    expect(JSON.parse(storage.getItem(SHORTCUTS_STORAGE_KEY) ?? '{}')).toEqual({ chatFind: ['Mod', 'Shift', 'F'] })
    expect(loadShortcutOverrides()).toEqual({ chatFind: ['Mod', 'Shift', 'F'] })
  })

  it('falls back to defaults when storage is empty or broken', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => 'not json', setItem: () => {}, removeItem: () => {} }, dispatchEvent: () => true })
    expect(loadShortcutOverrides()).toEqual({})
    expect(bindingFor('chatFind')).toEqual(['Mod', 'F'])
  })

  it('matches keydown events against default and overridden bindings', () => {
    const storage = fakeStorage()
    vi.stubGlobal('window', { localStorage: storage, dispatchEvent: () => true })
    const up = { key: 'ArrowUp', altKey: true }
    const down = { key: 'ArrowDown', altKey: true }
    expect(matchesShortcut(up, 'chatPrevPrompt', {}, 'windows')).toBe(true)
    expect(matchesShortcut(down, 'chatPrevPrompt', {}, 'windows')).toBe(false)
    expect(matchesShortcut({ key: 'ArrowUp' }, 'chatPrevPrompt', {}, 'windows')).toBe(false)
    expect(matchesShortcut({ key: 'f', ctrlKey: true }, 'chatFind', {}, 'windows')).toBe(true)
    expect(matchesShortcut({ key: 'f', metaKey: true }, 'chatFind', {}, 'mac')).toBe(true)
    expect(matchesShortcut({ key: 'f', ctrlKey: true }, 'chatFind', {}, 'mac')).toBe(false)

    saveShortcutOverrides({ chatFind: ['Mod', 'Shift', 'F'] })
    expect(matchesShortcut({ key: 'f', ctrlKey: true }, 'chatFind', undefined, 'windows')).toBe(false)
    expect(matchesShortcut({ key: 'F', ctrlKey: true, shiftKey: true }, 'chatFind', undefined, 'windows')).toBe(true)
  })

  it('formats labels per platform', () => {
    expect(bindingLabel('chatFind', {}, 'windows')).toBe('Ctrl+F')
    expect(bindingLabel('chatFind', {}, 'mac')).toBe('⌘F')
    expect(bindingLabel('chatPrevPrompt', {}, 'windows')).toBe('Alt+↑')
  })
})
