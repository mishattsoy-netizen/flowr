import { describe, it, expect } from 'vitest';
import { ancestorFrameIds, rangeLayerRowIds, type LayerRowRef } from './layerTree';

const rows: LayerRowRef[] = [
  { key: 'f1', ids: ['f1'] },
  { key: 'g1', ids: ['a', 'b'] },
  { key: 'c', ids: ['c'] },
  { key: 'd', ids: ['d'] },
];

describe('rangeLayerRowIds (Shift-click range in the Layers tree)', () => {
  it('selects every visible row between anchor and target, inclusive', () => {
    expect(rangeLayerRowIds(rows, 'f1', 'c')).toEqual(['f1', 'a', 'b', 'c']);
    expect(rangeLayerRowIds(rows, 'c', 'f1')).toEqual(['f1', 'a', 'b', 'c']);
  });

  it('expands group rows to their member ids', () => {
    expect(rangeLayerRowIds(rows, 'g1', 'd')).toEqual(['a', 'b', 'c', 'd']);
    expect(rangeLayerRowIds(rows, 'g1', 'g1')).toEqual(['a', 'b']);
  });

  it('handles an unknown anchor (falls back to the target row) and unknown target (empty)', () => {
    expect(rangeLayerRowIds(rows, 'missing', 'd')).toEqual(['d']);
    expect(rangeLayerRowIds(rows, 'f1', 'missing')).toEqual([]);
  });

  it('never repeats ids', () => {
    const dup: LayerRowRef[] = [{ key: 'x', ids: ['a'] }, { key: 'y', ids: ['a', 'b'] }];
    expect(rangeLayerRowIds(dup, 'x', 'y')).toEqual(['a', 'b']);
  });
});

describe('ancestorFrameIds (reveal nested layers)', () => {
  const blocks = [
    { id: 'frame1' },
    { id: 'frame2', parentId: 'frame1' },
    { id: 'child', parentId: 'frame2' },
    { id: 'loose' },
    { id: 'orphan', parentId: 'ghost' },
  ];

  it('returns the frame chain nearest first', () => {
    expect(ancestorFrameIds('child', blocks)).toEqual(['frame2', 'frame1']);
    expect(ancestorFrameIds('frame2', blocks)).toEqual(['frame1']);
  });

  it('returns nothing for top-level blocks, unknown ids and broken parent links', () => {
    expect(ancestorFrameIds('loose', blocks)).toEqual([]);
    expect(ancestorFrameIds('nope', blocks)).toEqual([]);
    expect(ancestorFrameIds('orphan', blocks)).toEqual([]);
  });

  it('survives a parent cycle without looping forever', () => {
    const cyclic = [{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }];
    expect(ancestorFrameIds('a', cyclic)).toEqual(['b']);
  });
});
