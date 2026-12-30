import { describe, it, expect } from 'vitest';
import { selectionAfterClick, stepLayerOrder, type SelectionBlock } from './selection';

const blocks: SelectionBlock[] = [
  { id: 'a' },
  { id: 'b' },
  { id: 'c' },
  { id: 'g1', groupId: 'gA' },
  { id: 'g2', groupId: 'gA' },
  { id: 'h1', groupId: 'gB' },
  { id: 'h2', groupId: 'gB' },
];
const S = (...ids: string[]) => new Set(ids);

describe('selectionAfterClick — plain click', () => {
  it('selects a top-level layer alone', () => {
    expect([...selectionAfterClick(S('a', 'b'), 'c', blocks)]).toEqual(['c']);
  });
  it('selects the whole group when clicking one member', () => {
    expect([...selectionAfterClick(S(), 'g1', blocks)].sort()).toEqual(['g1', 'g2']);
  });
  it('narrows to the member when its group is already fully selected', () => {
    expect([...selectionAfterClick(S('g1', 'g2', 'a'), 'g1', blocks)]).toEqual(['g1']);
  });
});

describe('selectionAfterClick — Shift-click (additive)', () => {
  it('adds then removes a top-level layer', () => {
    const added = selectionAfterClick(S('a'), 'b', blocks, { additive: true });
    expect([...added].sort()).toEqual(['a', 'b']);
    const removed = selectionAfterClick(added, 'a', blocks, { additive: true });
    expect([...removed]).toEqual(['b']);
  });
  it('toggles the whole group atomically (adds all members, then removes all)', () => {
    const added = selectionAfterClick(S('a'), 'g1', blocks, { additive: true });
    expect([...added].sort()).toEqual(['a', 'g1', 'g2']);
    const removed = selectionAfterClick(added, 'g2', blocks, { additive: true });
    expect([...removed]).toEqual(['a']);
  });
  it('adds a partial group in full instead of leaving the clicked member out', () => {
    // Regression: the old CanvasPage logic left the clicked layer unselected after Shift-click.
    const out = selectionAfterClick(S('g1'), 'g2', blocks, { additive: true });
    expect([...out].sort()).toEqual(['g1', 'g2']);
  });
});

describe('selectionAfterClick — ⌘/Ctrl-click (deep)', () => {
  it('deep-selects a single group member from another selection', () => {
    const out = selectionAfterClick(S('a', 'g1', 'g2'), 'g2', blocks, { deep: true });
    expect([...out]).toEqual(['g2']);
  });
  it('keeps a sole deep selection unchanged', () => {
    const out = selectionAfterClick(S('g2'), 'g2', blocks, { deep: true });
    expect([...out]).toEqual(['g2']);
  });
  it('⌘⇧-click toggles just that layer without touching its group siblings', () => {
    const added = selectionAfterClick(S('a'), 'g1', blocks, { additive: true, deep: true });
    expect([...added].sort()).toEqual(['a', 'g1']);
    const removed = selectionAfterClick(added, 'g1', blocks, { additive: true, deep: true });
    expect([...removed]).toEqual(['a']);
  });
});

describe('stepLayerOrder — one-step z-order for the selection', () => {
  // ascending z: a(1) < b(2) < c(3) < d(4)
  const z = [
    { id: 'a', zIndex: 1 },
    { id: 'b', zIndex: 2 },
    { id: 'c', zIndex: 3 },
    { id: 'd', zIndex: 4 },
  ];
  const apply = (updates: { id: string; zIndex: number }[]) => {
    const next = z.map((b) => ({ ...b }));
    updates.forEach((u) => { const t = next.find((b) => b.id === u.id); if (t) t.zIndex = u.zIndex; });
    return next.sort((x, y) => x.zIndex - y.zIndex).map((b) => b.id).join('');
  };

  it('moves a single layer one step forward by swapping with its neighbour', () => {
    const u = stepLayerOrder(z, S('b'), 'forward');
    expect(apply(u)).toBe('acbd');
    expect(u.find((x) => x.id === 'b')?.zIndex).toBe(3);
  });

  it('moves a single layer one step backward', () => {
    expect(apply(stepLayerOrder(z, S('c'), 'backward'))).toBe('acbd');
  });

  it('moves a contiguous run past the next neighbour keeping its order', () => {
    expect(apply(stepLayerOrder(z, S('a', 'b'), 'forward'))).toBe('cabd');
    expect(apply(stepLayerOrder(z, S('c', 'd'), 'backward'))).toBe('acdb');
  });

  it('moves a non-contiguous selection forward as a span without losing order', () => {
    // a and c selected: span a..d rotates past d → d a b c
    expect(apply(stepLayerOrder(z, S('a', 'c'), 'forward'))).toBe('dabc');
  });

  it('is a no-op at the edges and without a selection', () => {
    expect(stepLayerOrder(z, S('d'), 'forward')).toEqual([]);
    expect(stepLayerOrder(z, S('a'), 'backward')).toEqual([]);
    expect(stepLayerOrder(z, S('zzz'), 'forward')).toEqual([]);
    expect(stepLayerOrder(z, S(), 'backward')).toEqual([]);
  });

  it('buckets by parent: a frame child never crosses top-level layers', () => {
    const mixed = [
      { id: 'top1', zIndex: 1 },
      { id: 'top2', zIndex: 10 },
      { id: 'kid', zIndex: 5, parentId: 'f1' },
    ];
    expect(stepLayerOrder(mixed, S('kid'), 'forward')).toEqual([]);
    expect(stepLayerOrder(mixed, S('top1'), 'forward')).toEqual([{ id: 'top2', zIndex: 1 }, { id: 'top1', zIndex: 10 }]);
  });
});
