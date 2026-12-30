import { describe, it, expect } from 'vitest';
import {
  MIXED,
  clampNumber,
  formatFieldNumber,
  isMixed,
  mixedOf,
  parseNumberExpression,
  snapToStep,
  stepNumber,
} from './inspectorField';
import type { EditorBlock } from '@/data/store.types';
import { getBlockLabel } from './blockLabel';

describe('parseNumberExpression (Inspector field math)', () => {
  it('accepts plain numbers, decimals, comma decimals and signs', () => {
    expect(parseNumberExpression('42')).toBe(42);
    expect(parseNumberExpression(' 12.5 ')).toBe(12.5);
    expect(parseNumberExpression('12,5')).toBe(12.5);
    expect(parseNumberExpression('-7')).toBe(-7);
    expect(parseNumberExpression('+3')).toBe(3);
    expect(parseNumberExpression('.5')).toBe(0.5);
  });

  it('evaluates + - * / with precedence and parentheses', () => {
    expect(parseNumberExpression('100+20')).toBe(120);
    expect(parseNumberExpression('100 - 20 - 5')).toBe(75);
    expect(parseNumberExpression('(640-40)/2')).toBe(300);
    expect(parseNumberExpression('12*2+1')).toBe(25);
    expect(parseNumberExpression('10/4')).toBe(2.5);
    expect(parseNumberExpression('-3*4')).toBe(-12);
    expect(parseNumberExpression('2×(3+1)')).toBe(8);
    expect(parseNumberExpression('8÷2')).toBe(4);
  });

  it('rejects garbage, unbalanced parens and division by zero', () => {
    expect(parseNumberExpression('')).toBeNull();
    expect(parseNumberExpression('abc')).toBeNull();
    expect(parseNumberExpression('10+')).toBeNull();
    expect(parseNumberExpression('(1+2')).toBeNull();
    expect(parseNumberExpression('10/0')).toBeNull();
    expect(parseNumberExpression('5 px')).toBeNull();
    expect(parseNumberExpression('1+2)')).toBeNull();
  });
});

describe('stepping / clamping / formatting', () => {
  it('↑/↓ steps by 1, Shift by 10, decimals by step precision', () => {
    expect(stepNumber(10, 1)).toBe(11);
    expect(stepNumber(10, -1)).toBe(9);
    expect(stepNumber(10, 1, 1, true)).toBe(20);
    expect(stepNumber(10, -1, 1, true)).toBe(0);
    expect(stepNumber(0.1, 1, 0.1)).toBe(0.2);
    expect(snapToStep(10.04, 0.1)).toBe(10);
  });

  it('clamps to min/max and formats without float noise', () => {
    expect(clampNumber(150, 0, 100)).toBe(100);
    expect(clampNumber(-5, 0)).toBe(0);
    expect(clampNumber(5)).toBe(5);
    expect(formatFieldNumber(12.3456001)).toBe('12');
    expect(formatFieldNumber(12.3456001, 2)).toBe('12.35');
    expect(formatFieldNumber(0.1 + 0.2, 2)).toBe('0.3');
  });
});

describe('mixed values across a selection', () => {
  it('returns the shared value or MIXED', () => {
    const a = { width: 100 } as EditorBlock;
    const b = { width: 100 } as EditorBlock;
    const c = { width: 140 } as EditorBlock;
    expect(mixedOf([a, b], (x: EditorBlock) => x.width)).toBe(100);
    expect(isMixed(mixedOf([a, c], (x: EditorBlock) => x.width))).toBe(true);
    expect(mixedOf([], (x: EditorBlock) => x.width)).toBeUndefined();
    expect(mixedOf([a, c], (x: EditorBlock) => x.width)).toBe(MIXED);
  });
});

describe('getBlockLabel (shared Layers / Inspector name)', () => {
  const base = { id: 'b1', type: 'shape', shapeKind: 'rect', content: '' } as EditorBlock;
  it('prefers the Inspector rename, then frame title, content, kind', () => {
    expect(getBlockLabel({ ...base, canvasStyleExt: { name: 'Poster bg' } })).toBe('Poster bg');
    expect(getBlockLabel({ ...base, type: 'frame', content: 'Hero' } as EditorBlock)).toBe('Hero');
    expect(getBlockLabel({ ...base, content: '<b>Hello</b> world' })).toBe('Hello world');
    expect(getBlockLabel({ ...base })).toBe('Rect');
    expect(getBlockLabel({ ...base, stats: undefined } as EditorBlock)).toBe('Rect');
    expect(getBlockLabel({ ...base, type: 'image' } as EditorBlock)).toBe('Image');
  });
});
