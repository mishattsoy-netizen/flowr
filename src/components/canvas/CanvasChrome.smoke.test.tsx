import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/canvasExport', () => ({
  exportCanvasToPng: vi.fn().mockResolvedValue(undefined),
  copyCanvasToClipboard: vi.fn().mockResolvedValue(true),
}));

import { CanvasToolbar, type CanvasToolbarProps } from './CanvasToolbar';
import { CanvasContextBar, TEXT_SIZE_PRESETS, QUICK_FILLS, QUICK_STROKES } from './CanvasContextBar';
import type { EditorBlock } from '@/data/store';

const noop = () => {};

const toolbarProps: CanvasToolbarProps = {
  activeTool: 'select',
  setActiveTool: noop,
  shapeTool: 'rect',
  strokeWidth: 2,
  strokeColor: '#E9E9E2',
  onStrokeWidthChange: noop,
  onAskAi: noop,
};

describe('CanvasToolbar (S7 layout)', () => {
  it('renders one pill with Select, Shapes, Arrow, Text, Section, Media and Ask — no zoom/history/lock/eraser, no dividers', () => {
    const html = renderToStaticMarkup(<CanvasToolbar {...toolbarProps} />);
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('aria-label="Design tools"');
    for (const label of ['Select (V)', 'Shape picker', 'Line tools', 'Text (T)', 'Section (F)', 'Media (I)', 'Ask about this board']) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    for (const gone of ['Zoom in', 'Zoom out', 'Undo (Ctrl+Z)', 'Redo (Ctrl+Y)', 'Eraser (E)', 'Tool lock (Q)', 'Shape picker\"', 'Ask AI']) {
      if (gone === 'Shape picker\"') continue;
      expect(html).not.toContain(`aria-label="${gone}"`);
    }
    expect(html).not.toContain('Ask AI');
    // No hairline dividers between groups (ChromeDivider renders w-px).
    expect(html).not.toContain('w-px');
  });

  it('active tool tile is a solid brand-blue square; shape button follows shapeTool when no geo tool is active', () => {
    const html = renderToStaticMarkup(<CanvasToolbar {...toolbarProps} shapeTool="diamond" activeTool="select" />);
    expect(html).toContain('aria-label="Diamond (D)"');
    expect(html).toMatch(/aria-label="Select \(V\)"[^>]*class="[^"]*bg-\[var\(--brand-blue\)\]/);
    const geoHtml = renderToStaticMarkup(<CanvasToolbar {...toolbarProps} shapeTool="rect" activeTool="ellipse" />);
    expect(geoHtml).toContain('aria-label="Ellipse (O)"');
  });

  it('select family shows the current sub-tool (Hand, Scale) as the active blue tile', () => {
    const hand = renderToStaticMarkup(<CanvasToolbar {...toolbarProps} activeTool="move" />);
    expect(hand).toMatch(/aria-label="Hand \(H\)"[^>]*class="[^"]*bg-\[var\(--brand-blue\)\]/);
    const scale = renderToStaticMarkup(<CanvasToolbar {...toolbarProps} activeTool="scale" />);
    expect(scale).toMatch(/aria-label="Scale \(K\)"[^>]*class="[^"]*bg-\[var\(--brand-blue\)\]/);
  });
});

const shapeBlock = { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', canvasStyleExt: { fill: '#2A78D6', fillOpacity: 0.15, stroke: '#D9A441', strokeWidth: 3.5 } } as unknown as EditorBlock;
const textBlock = { id: 'T1', type: 'text', content: 'Hi', fontSize: 28, canvasStyleExt: {} } as unknown as EditorBlock;

const barProps = {
  selected: [shapeBlock],
  styleOpen: true,
  onFill: noop,
  onStroke: noop,
  onStrokeWidth: noop,
  onFontSize: noop,
  onToggleLock: noop,
  onDuplicate: noop,
  onLayerOrder: noop,
  onDelete: noop,
  onToggleStyle: noop,
  onShapeKind: noop,
};

describe('CanvasContextBar (contextual style bar above the selection)', () => {
  it('renders colour, weight, lock, duplicate, z-order, style toggle and delete for a shape', () => {
    const html = renderToStaticMarkup(<CanvasContextBar {...barProps} />);
    expect(html).toContain('aria-label="Selection style"');
    for (const label of ['Colour', 'Stroke weight: Medium', 'Lock', 'Duplicate (Ctrl+D)', 'Bring to front', 'Send to back', 'Style panel', 'Delete (Delete/Backspace)']) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    // No text tool in the bar unless a text block is selected.
    expect(html).not.toContain('Text size:');
  });

  it('shows the text size control with the current size when a text block is selected', () => {
    const html = renderToStaticMarkup(<CanvasContextBar {...barProps} selected={[textBlock]} />);
    expect(html).toContain('aria-label="Text size: 28"');
  });

  it('shape-type control appears for a single geo shape (S3), not for multi-selection', () => {
    const single = renderToStaticMarkup(<CanvasContextBar {...barProps} />);
    expect(single).toContain('aria-label="Shape type: Rectangle"');
    const multi = renderToStaticMarkup(<CanvasContextBar {...barProps} selected={[shapeBlock, { ...shapeBlock, id: 'S2' } as EditorBlock]} />);
    expect(multi).not.toContain('Shape type:');
  });

  it('lock button reflects an all-locked selection', () => {
    const locked = { ...shapeBlock, canvasStyleExt: { ...shapeBlock.canvasStyleExt, locked: true } } as unknown as EditorBlock;
    const html = renderToStaticMarkup(<CanvasContextBar {...barProps} selected={[locked]} />);
    expect(html).toContain('aria-label="Unlock"');
  });

  it('preset lists stay aligned with the style panel values', () => {
    expect(TEXT_SIZE_PRESETS.map((p) => p.size)).toEqual([16, 20, 28, 36]);
    expect(QUICK_FILLS[0]).toEqual({ label: 'No fill', value: 'transparent', opacity: 0 });
    expect(QUICK_STROKES.map((c) => c.label)).toEqual(['Default', 'Accent', 'Blue', 'Purple', 'Green', 'Red']);
  });
});
