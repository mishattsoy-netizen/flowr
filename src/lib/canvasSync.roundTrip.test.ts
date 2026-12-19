import { describe, it, expect } from 'vitest';
import { __testables } from './canvasSync';
import type { EditorBlock } from '@/data/store.types';

const { blockToRow, rowToBlock } = __testables;

/**
 * A bound arrow label is an ordinary text block whose containerId points at the arrow. If that
 * link doesn't survive the row round trip, the label comes back as a free-floating text block
 * sitting at its stored x/y — it visibly detaches from its arrow on refresh.
 */
describe('canvas block row round trip', () => {
  const label: EditorBlock = {
    id: 'T1',
    type: 'text',
    content: 'sends request to',
    canvasId: 'c1',
    containerId: 'A1',
    x: 10,
    y: 20,
    width: 80,
    height: 20,
    fontSize: 16,
    textAlign: 'center',
  };

  it('preserves containerId so a bound label stays attached', () => {
    const row = blockToRow(label, 'u1', 'w1');
    expect(rowToBlock(row).containerId).toBe('A1');
  });

  it('leaves containerId undefined for blocks that never had one', () => {
    const plain: EditorBlock = { id: 'T2', type: 'text', content: 'hi', canvasId: 'c1', x: 0, y: 0 };
    expect(rowToBlock(blockToRow(plain, 'u1', 'w1')).containerId).toBeUndefined();
  });

  it('preserves the arrow-side binding fields alongside it', () => {
    const arrow: EditorBlock = {
      id: 'A1',
      type: 'shape',
      shapeKind: 'arrow',
      content: '',
      canvasId: 'c1',
      points: [[0, 0], [100, 100]],
      startBinding: { blockId: 'S1', focus: 0.5, gap: 4 },
      pathMode: 'elbow',
    };
    const back = rowToBlock(blockToRow(arrow, 'u1', 'w1'));
    expect(back.startBinding).toEqual({ blockId: 'S1', focus: 0.5, gap: 4 });
    expect(back.pathMode).toBe('elbow');
    expect(back.points).toEqual([[0, 0], [100, 100]]);
  });
});
