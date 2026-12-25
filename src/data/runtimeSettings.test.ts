import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  confirmDeleteEnabled,
  readLastEntity,
  rememberLastEntity,
  resolveStartupEntityId,
  setConfirmDeleteSetting,
  setStartupViewSetting,
} from './runtimeSettings';

describe('resolveStartupEntityId', () => {
  const valid = new Set(['dashboard', 'tracker', 'n_1', 'n_2']);

  it('home always opens the dashboard', () => {
    expect(resolveStartupEntityId('home', 'n_1', valid)).toBe('dashboard');
    expect(resolveStartupEntityId('home', null, valid)).toBe('dashboard');
  });

  it('last restores a remembered entity that still exists', () => {
    expect(resolveStartupEntityId('last', 'n_2', valid)).toBe('n_2');
    expect(resolveStartupEntityId('last', 'tracker', valid)).toBe('tracker');
  });

  it('last ignores a missing or stale entity and keeps the current view', () => {
    expect(resolveStartupEntityId('last', null, valid)).toBeNull();
    expect(resolveStartupEntityId('last', 'n_deleted', valid)).toBeNull();
    expect(resolveStartupEntityId('last', '', valid)).toBeNull();
  });
});

describe('runtime setting mirrors', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setConfirmDeleteSetting(true);
    setStartupViewSetting('last');
  });

  it('confirm-delete setter flips the synchronous check', () => {
    expect(confirmDeleteEnabled()).toBe(true);
    setConfirmDeleteSetting(false);
    expect(confirmDeleteEnabled()).toBe(false);
    setConfirmDeleteSetting(true);
    expect(confirmDeleteEnabled()).toBe(true);
  });

  it('last entity is remembered per vault path', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    rememberLastEntity('C:/vaults/a', 'n_1');
    rememberLastEntity('C:/vaults/b', 'tracker');
    expect(readLastEntity('C:/vaults/a')).toBe('n_1');
    expect(readLastEntity('C:/vaults/b')).toBe('tracker');
    rememberLastEntity(undefined, 'n_9');
    expect(store.size).toBe(2);
  });
});
