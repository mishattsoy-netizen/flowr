import { describe, it, expect } from 'vitest';
import { buildComponent, COMPONENT_TYPES } from './uiKit';
import { boundLabelOf, type AgentPage } from './agentOps';

const page = (): AgentPage => ({ id: 'p1', name: 'Page 1', shapes: [], bindings: [] });

describe('uiKit components (design polish)', () => {
  it('button: pill-ish rect with bold label, link and auto width; all parts share one groupId', () => {
    const p = page();
    const res = buildComponent(p, { type: 'button', x: 100, y: 100, text: 'Get started', link: 'https://flowr.local', variant: 'primary' });
    const shape = p.shapes.find((s) => s.id === res.ids[0])!;
    expect(shape.shapeKind).toBe('rect');
    expect(shape.canvasStyleExt?.fill).toBe('#D9A441');
    expect(shape.canvasStyleExt?.link).toBe('https://flowr.local');
    expect(shape.canvasStyleExt?.cornerRadius).toBeGreaterThan(8);
    const label = boundLabelOf(p, shape.id)!;
    expect(label.content).toBe('Get started');
    expect(label.fontWeight).toBe(600);
    expect(label.canvasStyleExt?.stroke).toBe('#1c1c1b');
    expect(res.bounds.width).toBeGreaterThan(120);
    expect(res.bounds.height).toBe(48);
    // every added block (shape + label) is in the same group
    expect(p.shapes.every((s) => s.groupId === res.groupId)).toBe(true);
  });

  it('browser frame: chrome bar, 3 dots, URL pill and an inner content box below the bar', () => {
    const p = page();
    const res = buildComponent(p, { type: 'browser', x: 0, y: 0, width: 1280, height: 800, text: 'https://flowr.local' });
    expect(res.bounds).toEqual({ x: 0, y: 0, width: 1280, height: 800 });
    expect(res.inner).toEqual({ x: 1, y: 49, width: 1278, height: 750 });
    const dots = p.shapes.filter((s) => s.shapeKind === 'ellipse');
    expect(dots).toHaveLength(3);
    expect(p.shapes.some((s) => (s.content ?? '').includes('flowr.local'))).toBe(true);
  });

  it('phone frame returns an inner screen box; navbar builds brand, links and a CTA with link', () => {
    const p = page();
    const phone = buildComponent(p, { type: 'phone', x: 0, y: 0 });
    expect(phone.inner!.y).toBeGreaterThan(60);
    expect(phone.inner!.width).toBeLessThan(390);
    const nav = buildComponent(p, { type: 'navbar', x: 0, y: 100, width: 1200, items: ['A', 'B'], text: 'Acme', link: 'https://acme.test' });
    expect(nav.bounds.width).toBe(1200);
    const linked = p.shapes.filter((s) => s.canvasStyleExt?.link === 'https://acme.test');
    expect(linked.length).toBe(1);
    expect(p.shapes.some((s) => (s.content ?? '') === 'Acme')).toBe(true);
  });

  it('every component type builds without throwing; toggle/tabs/chip/avatar/input/card add their pieces', () => {
    const p = page();
    for (const type of COMPONENT_TYPES) {
      const res = buildComponent(p, { type, x: 0, y: 0, text: type, items: ['One', 'Two'] });
      expect(res.ids.length).toBeGreaterThan(0);
    }
    expect(p.shapes.length).toBeGreaterThan(20);
  });

  it('rejects unknown component types and bad coordinates', () => {
    const p = page();
    expect(() => buildComponent(p, { type: 'carousel' as never, x: 0, y: 0 })).toThrow(/Unknown component/);
    expect(() => buildComponent(p, { type: 'button', x: undefined as never, y: 0 })).toThrow(/numeric x and y/);
  });
});
