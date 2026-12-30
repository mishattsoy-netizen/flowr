import { describe, it, expect } from 'vitest';
import { renderPageSvg, svgHtmlDocument } from './renderPageSvg';
import type { EditorBlock } from '@/data/store.types';

const shape = (o: Partial<EditorBlock>): EditorBlock => ({
  id: 's1', type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 160, height: 80, ...o,
} as EditorBlock);
const text = (o: Partial<EditorBlock>): EditorBlock => ({
  id: 't1', type: 'text', content: '', x: 0, y: 0, width: 20, height: 26, fontSize: 20, ...o,
} as EditorBlock);

describe('renderPageSvg (S8.1 board export)', () => {
  it('empty page → 800×600 background-filled svg', () => {
    const r = renderPageSvg({ shapes: [] });
    expect(r.width).toBe(800);
    expect(r.height).toBe(600);
    expect(r.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(r.svg).toContain('<rect x="0" y="0" width="800" height="600" fill="#141413"');
  });

  it('shape fill/stroke + default light fill gets DARK bound label (white-on-white fix holds in export)', () => {
    const rect = shape({ id: 'A', x: 100, y: 100, width: 200, height: 100, canvasStyleExt: { fill: '#e8e8e1', fillOpacity: 1 } });
    const label = text({ id: 'L', content: 'Box A', containerId: 'A', x: 150, y: 140, width: 60, height: 25, canvasStyleExt: { stroke: 'var(--bone-100)' } });
    const r = renderPageSvg({ shapes: [rect, label] });
    expect(r.svg).toContain('fill="#e8e8e1"');
    expect(r.svg).toContain('fill-opacity="1"');
    // label text painted dark, not the near-white token
    expect(r.svg).toMatch(/<text[^>]*fill="#1c1c1b"[^>]*>Box A<\/text>/);
    // viewBox padded around the rect (24 default)
    expect(r.svg).toContain('viewBox="74 74 252 152"');
  });

  it('dark container keeps the light default label; tokens resolve to dark-theme colours', () => {
    const rect = shape({ id: 'B', x: 0, y: 0, canvasStyleExt: { fill: '#242423', fillOpacity: 1, stroke: 'var(--brand-blue)', strokeWidth: 2 } });
    const label = text({ id: 'L2', content: 'On dark', containerId: 'B', canvasStyleExt: { stroke: 'var(--bone-100)' } });
    const r = renderPageSvg({ shapes: [rect, label] });
    expect(r.svg).toContain('stroke="#2A78D6"');
    expect(r.svg).toMatch(/<text[^>]*fill="#eeeee8"[^>]*>On dark<\/text>/);
  });

  it('free text block: rgba token, left anchor, multi-line', () => {
    const t = text({ id: 'T', content: 'Hello\nFlowr', x: 50, y: 60, canvasStyleExt: { stroke: 'var(--bone-90)' } });
    const r = renderPageSvg({ shapes: [t] });
    expect(r.svg).toContain('fill="rgba(233,233,226,0.9)"');
    expect(r.svg).toContain('text-anchor="start"');
    expect(r.svg).toContain('>Hello<');
    expect(r.svg).toContain('>Flowr<');
  });

  it('fixed-width text wraps inside its box', () => {
    const t = text({ id: 'TF', content: 'one two three four five six', x: 0, y: 0, width: 80, fixedWidth: true });
    const r = renderPageSvg({ shapes: [t] });
    const textLines = (r.svg.match(/<text /g) ?? []).length;
    expect(textLines).toBeGreaterThan(1);
  });

  it('sticky uses amber + fill-opacity 0.3 and keeps LIGHT label text', () => {
    const sticky = shape({ id: 'S', shapeKind: 'sticky', x: 0, y: 0, width: 180, height: 120, canvasStyleExt: { fill: '#D9A441', fillOpacity: 0.3, stroke: '#D9A441', strokeOpacity: 0.75, strokeWidth: 1.5 } });
    const label = text({ id: 'SL', content: 'Note', containerId: 'S', fontSize: 18, canvasStyleExt: { stroke: 'var(--bone-100)' } });
    const r = renderPageSvg({ shapes: [sticky, label] });
    expect(r.svg).toContain('fill="#D9A441"');
    expect(r.svg).toContain('fill-opacity="0.3"');
    expect(r.svg).toMatch(/<text[^>]*fill="#eeeee8"[^>]*>Note<\/text>/);
  });

  it('bound elbow arrow: line path + arrowhead + label chip on the path', () => {
    const a = shape({ id: 'A', x: 0, y: 0, width: 100, height: 60, zIndex: 1 });
    const b = shape({ id: 'B', x: 400, y: 200, width: 100, height: 60, zIndex: 2 });
    const arrow = shape({
      id: 'AR', shapeKind: 'arrow', x: 0, y: 0, width: 0, height: 0, points: [[50, 30], [450, 230]], pathMode: 'elbow', zIndex: 3,
      endArrowhead: { type: 'filled-triangle' },
      canvasStyleExt: { stroke: '#D9A441', strokeWidth: 2 },
    });
    const label = text({ id: 'AL', content: 'go', containerId: 'AR', fontSize: 16, canvasStyleExt: { stroke: 'var(--bone-100)' } });
    const bindings = [
      { id: 'b1', shapeId: 'AR', end: 'start' as const, targetId: 'A', side: 'right' as const },
      { id: 'b2', shapeId: 'AR', end: 'end' as const, targetId: 'B', side: 'left' as const },
    ];
    const r = renderPageSvg({ shapes: [a, b, arrow, label], bindings });
    // stroked line + filled arrowhead + label text
    expect(r.svg).toMatch(/<path d="M[^"]+" fill="none" stroke="#D9A441" stroke-width="2"/);
    expect(r.svg).toMatch(/<path d="[^"]+" fill="#D9A441"/);
    expect(r.svg).toMatch(/<text[^>]*>go<\/text>/);
    // background mask rect behind the chip
    expect(r.svg).toContain('fill="#141413"');
  });

  it('hidden blocks (opacity 0) are skipped entirely, bounds shrink to the rest', () => {
    const visible = shape({ id: 'V', x: 0, y: 0, width: 100, height: 50 });
    const hidden = text({ id: 'H', content: 'ghost', x: 5000, y: 5000, canvasStyleExt: { opacity: 0 } });
    const r = renderPageSvg({ shapes: [visible, hidden] });
    expect(r.svg).not.toContain('ghost');
    expect(r.width).toBe(152); // 100 + stroke margin (1.5*2) + 2*24
  });

  it('a frame IS the artboard: export is exactly the frame, no dashed guide/title by default', () => {
    const frame = { id: 'F', type: 'frame', content: 'Poster', x: 0, y: 0, width: 400, height: 300 } as EditorBlock;
    const img = { id: 'I', type: 'image', content: '', x: 20, y: 40, width: 100, height: 80 } as EditorBlock;
    const r = renderPageSvg({ shapes: [frame, img] });
    expect(r.width).toBe(400);
    expect(r.height).toBe(300);
    expect(r.svg).toContain('viewBox="0 0 400 300"');
    expect(r.svg).not.toContain('stroke-dasharray="6 4"');
    expect(r.svg).not.toContain('>Poster<');
    expect(r.svg).toContain('>Image<'); // media placeholder
    // the authoring guide is still available on request
    const guided = renderPageSvg({ shapes: [frame] }, { includeFrames: true });
    expect(guided.svg).toContain('stroke-dasharray="6 4"');
    expect(guided.svg).toContain('>Poster<');
  });

  it('S4 token bindings: fillToken / strokeToken / textToken / fontRole / shadowToken resolve in export', () => {
    const rect = shape({
      id: 'TK', x: 100, y: 100, width: 200, height: 100,
      canvasStyleExt: { fill: '#111111', fillOpacity: 0.2, fillToken: 'brand-blue', stroke: '#222222', strokeToken: 'ink', shadowToken: 'menu' },
    });
    const label = text({
      id: 'TKL', content: 'Token label', containerId: 'TK', x: 150, y: 140, width: 60, height: 25,
      canvasStyleExt: { stroke: '#333333', textToken: 'bone-90' },
    });
    const free = text({
      id: 'TKF', content: 'Serif heading', x: 0, y: 300, width: 200, height: 30, fontSize: 24, fontFamily: 'sans',
      canvasStyleExt: { stroke: '#444444', textToken: 'ink', fontRole: 'display' },
    });
    const r = renderPageSvg({ shapes: [rect, label, free] });
    // fillToken wins over the raw fill (and its opacity); strokeToken wins over raw stroke
    expect(r.svg).toContain('fill="#2A78D6"');
    expect(r.svg).not.toContain('fill="#111111"');
    expect(r.svg).toContain('stroke="#eeeee8"');
    // textToken drives text ink over the raw stroke
    expect(r.svg).toMatch(/<text[^>]*fill="rgba\(233,233,226,0\.90?\)"[^>]*>Token label<\/text>/);
    expect(r.svg).toMatch(/<text[^>]*fill="#eeeee8"[^>]*>Serif heading<\/text>/);
    // fontRole=display wins over fontFamily=sans → serif export stack
    expect(r.svg).toContain('Libertinus Serif');
    // shadowToken=menu becomes a drop-shadow filter
    expect(r.svg).toContain('feDropShadow');
  });

  it('svgHtmlDocument wraps the svg for headless capture, with page size for PDF', () => {
    const html = svgHtmlDocument('<svg/>', 300, 200, '#141413', true);
    expect(html).toContain('@page { size: 300px 200px; margin: 0; }');
    expect(html).toContain('<svg/>');
  });
});

describe('renderPageSvg — design polish (gradients, shadows, icons, links, weights, label align)', () => {
  it('gradient fill becomes a linearGradient def + url() fill (angle respected)', () => {
    const shape1 = shape({ id: 'G', x: 0, y: 0, width: 200, height: 100, canvasStyleExt: { fill: '#000', fillOpacity: 1, gradient: { from: '#111111', to: '#ff8800', angle: 90 } } });
    const r = renderPageSvg({ shapes: [shape1] });
    expect(r.svg).toContain('<linearGradient id="g-G" x1="0.000" y1="0.500" x2="1.000" y2="0.500">');
    expect(r.svg).toContain('stop-color="#111111"');
    expect(r.svg).toContain('stop-color="#ff8800"');
    expect(r.svg).toContain('fill="url(#g-G)"');
  });

  it('shadow becomes an feDropShadow filter with rgba split into flood-color + flood-opacity', () => {
    const s = shape({ id: 'SH', canvasStyleExt: { fill: '#e8e8e1', fillOpacity: 1, shadow: { x: 0, y: 12, blur: 30, color: 'rgba(0,0,0,0.4)' } } });
    const r = renderPageSvg({ shapes: [s] });
    expect(r.svg).toContain('<filter id="sh-SH"');
    expect(r.svg).toContain('dy="12"');
    expect(r.svg).toContain('stdDeviation="15"');
    expect(r.svg).toContain('flood-color="#000000" flood-opacity="0.4"');
    expect(r.svg).toContain('filter="url(#sh-SH)"');
  });

  it('icon kind draws stroke paths scaled from the 24-unit grid; text weight, tracking and links are emitted', () => {
    const icon = shape({ id: 'IC', shapeKind: 'icon', x: 10, y: 10, width: 48, height: 48, canvasStyleExt: { icon: 'arrow-right', stroke: '#D9A441', strokeWidth: 2 } });
    const title = text({ id: 'TT', content: 'GO', x: 100, y: 60, fontSize: 40, fontWeight: 800, letterSpacing: 2, link: 'https://example.com', canvasStyleExt: { stroke: '#eeeee8' } });
    const r = renderPageSvg({ shapes: [icon, title] });
    expect(r.svg).toContain('translate(10 10) scale(2)');
    expect(r.svg).toContain('stroke="#D9A441" stroke-width="2"');
    expect(r.svg).toContain('font-weight="800"');
    expect(r.svg).toContain('letter-spacing="2"');
    expect(r.svg).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">');
  });

  it('shape links wrap the shape in <a>, and left-aligned shape labels sit at the padding edge', () => {
    const btn = shape({ id: 'B', x: 0, y: 0, width: 220, height: 56, canvasStyleExt: { fill: '#D9A441', fillOpacity: 1, cornerRadius: 12, link: 'https://flowr.local' } });
    const lbl = text({ id: 'BL', content: 'Open', containerId: 'B', textAlign: 'left', fontWeight: 600, canvasStyleExt: { stroke: '#1c1c1b' } });
    const r = renderPageSvg({ shapes: [btn, lbl] });
    expect(r.svg).toMatch(/<a href="https:\/\/flowr\.local"[^>]*><g>/);
    expect(r.svg).toContain('rx="12"');
    // left-aligned label: x = container.x + 12 padding (bold text anchored middle, box starts at 12 → width/2 offset)
    const m = /<text x="([0-9.]+)" y="([0-9.]+)"[^>]*text-anchor="middle"[^>]*>Open<\/text>/.exec(r.svg);
    expect(m).toBeTruthy();
    const x = Number(m![1]);
    expect(x).toBeGreaterThan(12);
    expect(x).toBeLessThan(60); // centred would be 110
  });
});
