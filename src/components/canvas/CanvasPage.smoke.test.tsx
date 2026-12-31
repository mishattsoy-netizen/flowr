import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/canvasExport', () => ({
  exportCanvasToPng: vi.fn().mockResolvedValue(undefined),
  copyCanvasToClipboard: vi.fn().mockResolvedValue(true),
}));

import { CanvasPage } from './CanvasPage';
import { hydrateCanvasEngine, peekCanvasEngine, resetCanvasEngines } from '@/lib/canvas/engine/registry';
import type { Entity } from '@/data/store';

/**
 * SSR smoke test for the whiteboard S1 wiring: CanvasPage must render its chrome and read
 * its blocks through the per-canvas engine context without throwing.
 * Note: zustand's `useStore` uses `api.getInitialState()` as the server snapshot, so the
 * shape DOM only appears after client hydration — the shape assertions below check the
 * engine state that the client render reads, not the SSR html.
 */

const entity = {
  id: 'c_smoke01',
  type: 'canvas',
  title: 'Smoke Board',
  parentId: null,
  lastModified: Date.now(),
  syncMode: 'local-only',
  canvasPattern: 'dots',
} as unknown as Entity;

function hydrateSmokeBoard() {
  hydrateCanvasEngine({
    id: 'c_smoke01',
    background: { pattern: 'dots' },
    camera: { x: 0, y: 0, scale: 1 },
    activePageId: 'p1',
    pages: [
      {
        id: 'p1',
        name: 'Page 1',
        shapes: [
          { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 100, y: 100, width: 200, height: 100, zIndex: 1, canvasStyleExt: { fill: '#333', stroke: '#fff' } } as never,
          { id: 'T1', type: 'text', content: 'Hello board', x: 120, y: 130, width: 120, height: 24, zIndex: 2, containerId: 'S1' } as never,
          {
            id: 'A1', type: 'shape', shapeKind: 'arrow', content: '', x: 0, y: 0, width: 0, height: 0, points: [[400, 150], [520, 150]], zIndex: 3,
            endBinding: { blockId: 'S1', side: 'right' },
          } as never,
          { id: 'F1', type: 'frame', content: 'Section', x: 50, y: 50, width: 600, height: 300, zIndex: 0 } as never,
        ],
      },
    ],
  });
}

beforeEach(() => {
  resetCanvasEngines();
});

describe('CanvasPage (SSR smoke, whiteboard S1 engine wiring)', () => {
  it('renders the canvas chrome (toolbar, zoom bar, layers panel, viewport) with a hydrated engine', () => {
    hydrateSmokeBoard();
    const html = renderToStaticMarkup(<CanvasPage entity={entity} />);
    expect(html).toContain('canvas-bg');
    expect(html).toContain('canvas-viewport-content');
    expect(html).toContain('100%');
    expect(html).toContain('data-canvas-rail="layers"');
    expect(html).not.toContain('data-canvas-topbar');
    expect(html).toContain('aria-label="Pages — current: Page 1"');
    expect(html).toMatch(/lucide-mouse-pointer2/);
  });

  it('the engine holds the hydrated shapes + attached binding the client render reads', () => {
    hydrateSmokeBoard();
    const { blocks } = peekCanvasEngine('c_smoke01')!.getState();
    expect(blocks.map((b) => b.id)).toEqual(['S1', 'T1', 'A1', 'F1']);
    expect(blocks.every((b) => b.canvasId === 'c_smoke01')).toBe(true);
    expect(blocks.find((b) => b.id === 'A1')!.endBinding).toEqual({ blockId: 'S1', side: 'right' });
  });

  it('renders an empty canvas without crashing when the engine has no shapes yet', () => {
    const html = renderToStaticMarkup(<CanvasPage entity={{ ...entity, id: 'c_empty' } as Entity} />);
    expect(html).toContain('canvas-bg');
    expect(peekCanvasEngine('c_empty')!.getState().blocks).toEqual([]);
  });
});
