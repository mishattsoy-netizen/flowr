import { describe, it, expect } from 'vitest';
import { flattenColumns } from './flattenColumns';
import type { EditorBlock } from '@/data/store.types';

// Old persisted notes may still contain the now-removed 'columns'/'column'
// block types. Cast through `any` to construct such fixtures without
// fighting the current (columns-free) BlockType union.
const legacyBlock = (b: any): EditorBlock => b as EditorBlock;

describe('flattenColumns', () => {
  it('leaves a columns-free tree untouched', () => {
    const blocks = [
      legacyBlock({ id: '1', type: 'text', content: 'hello' }),
      legacyBlock({ id: '2', type: 'text', content: 'world' }),
    ];
    expect(flattenColumns(blocks)).toEqual(blocks);
  });

  it('flattens a columns block into its columns\' children, in order', () => {
    const blocks = [
      legacyBlock({ id: 'before', type: 'text', content: 'before' }),
      legacyBlock({
        id: 'cols', type: 'columns', content: '', columnCount: 2,
        children: [
          legacyBlock({ id: 'col1', type: 'column', content: '', children: [
            legacyBlock({ id: 'a', type: 'text', content: 'A' }),
            legacyBlock({ id: 'b', type: 'text', content: 'B' }),
          ] }),
          legacyBlock({ id: 'col2', type: 'column', content: '', children: [
            legacyBlock({ id: 'c', type: 'text', content: 'C' }),
          ] }),
        ],
      }),
      legacyBlock({ id: 'after', type: 'text', content: 'after' }),
    ];

    const result = flattenColumns(blocks);

    expect(result.map(b => b.id)).toEqual(['before', 'a', 'b', 'c', 'after']);
    expect(result.every(b => (b.type as string) !== 'columns' && (b.type as string) !== 'column')).toBe(true);
  });

  it('flattens nested columns-in-columns', () => {
    const blocks = [
      legacyBlock({
        id: 'outer', type: 'columns', content: '',
        children: [
          legacyBlock({ id: 'outerCol', type: 'column', content: '', children: [
            legacyBlock({
              id: 'inner', type: 'columns', content: '',
              children: [
                legacyBlock({ id: 'innerCol', type: 'column', content: '', children: [
                  legacyBlock({ id: 'deep', type: 'text', content: 'deep' }),
                ] }),
              ],
            }),
          ] }),
        ],
      }),
    ];

    const result = flattenColumns(blocks);

    expect(result.map(b => b.id)).toEqual(['deep']);
  });

  it('drops an empty columns block to an empty result for that position', () => {
    const blocks = [
      legacyBlock({ id: 'before', type: 'text', content: 'before' }),
      legacyBlock({ id: 'cols', type: 'columns', content: '', children: [] }),
      legacyBlock({ id: 'after', type: 'text', content: 'after' }),
    ];

    const result = flattenColumns(blocks);

    expect(result.map(b => b.id)).toEqual(['before', 'after']);
  });

  it('recurses into non-columns blocks with children (e.g. lists)', () => {
    const blocks = [
      legacyBlock({
        id: 'list', type: 'bulletList', content: 'item',
        children: [
          legacyBlock({
            id: 'cols', type: 'columns', content: '',
            children: [
              legacyBlock({ id: 'col1', type: 'column', content: '', children: [
                legacyBlock({ id: 'nested', type: 'text', content: 'nested' }),
              ] }),
            ],
          }),
        ],
      }),
    ];

    const result = flattenColumns(blocks);

    expect(result[0].id).toBe('list');
    expect(result[0].children?.map(b => b.id)).toEqual(['nested']);
  });
});
