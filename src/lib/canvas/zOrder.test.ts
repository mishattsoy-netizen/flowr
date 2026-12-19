import { describe, it, expect } from 'vitest';
import { nextZIndex, moveSelectionInZOrder, byZIndexAscending } from './zOrder';
import type { EditorBlock } from '@/data/store.types';

function block(id: string, zIndex: number | undefined): EditorBlock {
  return { id, type: 'shape', content: '', canvasId: 'c1', zIndex } as EditorBlock;
}

describe('nextZIndex', () => {
  it('is one above the current maximum', () => {
    expect(nextZIndex([{ zIndex: 5 }, { zIndex: 12 }, { zIndex: 3 }])).toBe(13);
  });

  it('treats missing zIndex as 0', () => {
    expect(nextZIndex([{ zIndex: undefined }, { zIndex: 2 }])).toBe(3);
  });

  it('is 1 on an empty canvas', () => {
    expect(nextZIndex([])).toBe(1);
  });
});

describe('moveSelectionInZOrder', () => {
  // Sorted by zIndex ascending: back(1) -> mid(5) -> front(9)
  const blocks = [block('back', 1), block('mid', 5), block('front', 9)];

  /** Resolve the z-order the store would end up with after applying the returned updates. */
  function applied(src: EditorBlock[], updates: { id: string; zIndex: number }[]): string[] {
    const byId = new Map(updates.map(u => [u.id, u.zIndex]));
    return [...src]
      .map(b => ({ id: b.id, z: byId.get(b.id) ?? b.zIndex ?? 0 }))
      .sort((a, b) => a.z - b.z)
      .map(b => b.id);
  }

  it('moves a single block forward past its nearest sibling (old single-select behaviour)', () => {
    const updates = moveSelectionInZOrder(blocks, ['mid'], 'forward');
    expect(applied(blocks, updates)).toEqual(['back', 'front', 'mid']);
  });

  it('moves a single block backward past its nearest sibling', () => {
    const updates = moveSelectionInZOrder(blocks, ['mid'], 'backward');
    expect(applied(blocks, updates)).toEqual(['mid', 'back', 'front']);
  });

  it('never sends a selected block backward when the whole selection moves forward', () => {
    // The regression: mid+front selected, Bring Forward. The old per-id loop against a stale
    // snapshot left front BEHIND mid. The selection is already frontmost, so this is a no-op.
    const updates = moveSelectionInZOrder(blocks, ['mid', 'front'], 'forward');
    expect(updates).toEqual([]);
    expect(applied(blocks, updates)).toEqual(['back', 'mid', 'front']);
  });

  it('moves a contiguous selection forward past the one block sitting directly above it', () => {
    // back(1), mid(5), front(9), extra(13) with mid+front selected: `extra` drops behind the
    // whole pair and both selected blocks advance one slot, mid still behind front.
    const four = [block('back', 1), block('mid', 5), block('front', 9), block('extra', 13)];
    const updates = moveSelectionInZOrder(four, ['mid', 'front'], 'forward');
    const byId = new Map(updates.map(u => [u.id, u.zIndex]));
    const resolved = Object.fromEntries(four.map(b => [b.id, byId.get(b.id) ?? b.zIndex ?? 0]));
    expect(resolved).toEqual({ back: 1, extra: 5, mid: 9, front: 13 });
  });

  it('moves a non-contiguous selection forward together, preserving relative order', () => {
    const four = [block('a', 1), block('b', 2), block('c', 3), block('d', 4)];
    const updates = moveSelectionInZOrder(four, ['a', 'c'], 'forward');
    // a hops over b, c hops over d; a is still behind c.
    expect(applied(four, updates)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('moves a contiguous selection backward as a block', () => {
    const four = [block('a', 1), block('b', 2), block('c', 3), block('d', 4)];
    const updates = moveSelectionInZOrder(four, ['c', 'd'], 'backward');
    expect(applied(four, updates)).toEqual(['a', 'c', 'd', 'b']);
  });

  it('is a no-op when everything is selected', () => {
    expect(moveSelectionInZOrder(blocks, ['back', 'mid', 'front'], 'forward')).toEqual([]);
    expect(moveSelectionInZOrder(blocks, ['back', 'mid', 'front'], 'backward')).toEqual([]);
  });

  it('is a no-op at the boundary', () => {
    expect(moveSelectionInZOrder(blocks, ['front'], 'forward')).toEqual([]);
    expect(moveSelectionInZOrder(blocks, ['back'], 'backward')).toEqual([]);
  });

  it('ignores selected ids that are not on this canvas', () => {
    const updates = moveSelectionInZOrder(blocks, ['mid', 'ghost'], 'forward');
    expect(updates.map(u => u.id).sort()).toEqual(['front', 'mid']);
  });

  it('terminates and emits nothing for a tied pair (swapping equal values changes nothing)', () => {
    const tied = [block('orig', 5), block('clone', 5), block('top', 9)];
    expect(moveSelectionInZOrder(tied, ['orig'], 'forward')).toEqual([]);
    expect(moveSelectionInZOrder(tied, ['clone'], 'backward')).toEqual([]);
    // A tied pair can still move past a block with a genuinely different value: `top` drops to
    // the tied value and `clone` takes 9. `orig` keeps 5, so it stays tied with `top` — the tie
    // is preserved, not resolved, which is the documented limitation.
    const updates = moveSelectionInZOrder(tied, ['orig', 'clone'], 'forward');
    expect(updates).toEqual(expect.arrayContaining([
      { id: 'top', zIndex: 5 },
      { id: 'clone', zIndex: 9 },
    ]));
    expect(updates).toHaveLength(2);
  });

  it('treats missing zIndex as 0, same as the render layers will', () => {
    const withMissing = [block('a', undefined), block('b', 2)];
    const updates = moveSelectionInZOrder(withMissing, ['a'], 'forward');
    expect(updates).toEqual(expect.arrayContaining([
      { id: 'a', zIndex: 2 },
      { id: 'b', zIndex: 0 },
    ]));
  });
});

describe('byZIndexAscending', () => {
  it('sorts lowest zIndex first, so later render = painted on top', () => {
    const arr = [block('c', 3), block('a', 1), block('b', 2)];
    expect(arr.sort(byZIndexAscending).map(b => b.id)).toEqual(['a', 'b', 'c']);
  });

  it('treats missing zIndex as 0', () => {
    const arr = [block('has-z', 1), block('no-z', undefined)];
    expect(arr.sort(byZIndexAscending).map(b => b.id)).toEqual(['no-z', 'has-z']);
  });
});
