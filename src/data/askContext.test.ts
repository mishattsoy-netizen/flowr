import { describe, it, expect, beforeEach } from 'vitest';
import { applyAskCanvasView, clearAskCanvasContext, getAskCanvasContext, setAskCanvasContext } from './askContext';
import { describeViewRow, type ViewContext } from '@/lib/agent/viewContext';

beforeEach(() => clearAskCanvasContext());

describe('askContext (Ask AI about this board → view context)', () => {
  it('no ask context: behaves like before (returns the real view untouched)', () => {
    const chat: ViewContext = { kind: 'chat' };
    expect(applyAskCanvasView(chat)).toBe(chat);
    expect(applyAskCanvasView(null)).toBeNull();
  });

  it('after Ask AI on a board, a chat/missing view is replaced by the canvas (id + title kept)', () => {
    setAskCanvasContext({ id: 'c_abc', title: 'S8 Smoke Poster', path: 'notes/s8-smoke-poster.flowr.json' });
    expect(getAskCanvasContext()?.id).toBe('c_abc');
    const resolved = applyAskCanvasView({ kind: 'chat' })!;
    expect(resolved).toMatchObject({ kind: 'canvas', id: 'c_abc', title: 'S8 Smoke Poster', path: 'notes/s8-smoke-poster.flowr.json' });
    const row = describeViewRow(resolved)!;
    expect(row).toContain('canvas');
    expect(row).toContain('S8 Smoke Poster');
    expect(row).toContain('c_abc');
  });

  it('a real non-chat view always wins over the asked canvas', () => {
    setAskCanvasContext({ id: 'c_abc', title: 'Board' });
    const note: ViewContext = { kind: 'note', id: 'n_1', title: 'Meeting notes' };
    expect(applyAskCanvasView(note)).toBe(note);
  });

  it('clearAskCanvasContext removes the override', () => {
    setAskCanvasContext({ id: 'c_abc', title: 'Board' });
    clearAskCanvasContext();
    expect(applyAskCanvasView({ kind: 'chat' })).toEqual({ kind: 'chat' });
  });
});
