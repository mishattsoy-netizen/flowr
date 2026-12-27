import { describe, it, expect } from 'vitest';
import { buildComponent, COMPONENT_TYPES } from './uiKit';
import { boundLabelOf, type AgentPage } from './agentOps';
import { themeFromTokens, resolveDesignTheme, FLOWR_FALLBACK_TOKENS } from './designTheme';

const flowr = themeFromTokens(FLOWR_FALLBACK_TOKENS, 'flowr', 'Flowr');
const page = (): AgentPage => ({ id: 'p1', name: 'Page 1', shapes: [], bindings: [] });

describe('uiKit components — themed by the design system', () => {
  it('button: system accent fill, on-accent text, control radius, strong sans label, link, one group', () => {
    const p = page();
    const res = buildComponent(p, { type: 'button', x: 100, y: 100, text: 'Get started', link: 'https://flowr.local', variant: 'primary' }, flowr);
    const shape = p.shapes.find((s) => s.id === res.ids[0])!;
    expect(shape.shapeKind).toBe('rect');
    expect(shape.canvasStyleExt?.fill).toBe(flowr.colors.ink); // mono ink primary (flowr), not a hardcoded amber
    expect(shape.canvasStyleExt?.fill).not.toBe('#D9A441');
    expect(shape.canvasStyleExt?.link).toBe('https://flowr.local');
    expect(shape.canvasStyleExt?.cornerRadius).toBe(flowr.radii.control);
    expect(shape.canvasStyleExt?.shadow).toBeUndefined();
    const label = boundLabelOf(p, shape.id)!;
    expect(label.content).toBe('Get started');
    expect(label.fontWeight).toBe(flowr.weights.strong);
    expect(label.fontFamily).toBe(flowr.fonts.body);
    expect(label.canvasStyleExt?.stroke).toBe(flowr.colors.surface);
    // accent variant is the one accent colour with on-accent text
    const pa = page();
    const acc = buildComponent(pa, { type: 'button', x: 0, y: 0, text: 'Accent', variant: 'accent' }, flowr);
    const accShape = pa.shapes.find((s) => s.id === acc.ids[0])!;
    expect(accShape.canvasStyleExt?.fill).toBe(flowr.colors.accent);
    expect(boundLabelOf(pa, accShape.id)!.canvasStyleExt?.stroke).toBe(flowr.colors.onAccent);
    expect(res.bounds.height).toBe(44);
    expect(p.shapes.every((s) => s.groupId === res.groupId)).toBe(true);
  });

  it('card and browser are flat (design-system rule), use surface/rule tokens and panel radius', () => {
    const p = page();
    const card = buildComponent(p, { type: 'card', x: 0, y: 0 }, flowr);
    const cardShape = p.shapes.find((s) => s.id === card.ids[0])!;
    expect(cardShape.canvasStyleExt?.fill).toBe(flowr.colors.surface);
    expect(cardShape.canvasStyleExt?.cornerRadius).toBe(flowr.radii.card);
    expect(cardShape.canvasStyleExt?.shadow).toBeUndefined();
    const br = buildComponent(p, { type: 'browser', x: 0, y: 0, width: 1280, height: 800, text: 'https://flowr.local' }, flowr);
    const frame = p.shapes.find((s) => s.id === br.ids[0])!;
    expect(frame.canvasStyleExt?.cornerRadius).toBe(flowr.radii.panel);
    expect(br.inner).toEqual({ x: 1, y: 45, width: 1278, height: 754 });
  });

  it('phone returns an inner screen box; navbar builds brand (display serif), links and an accent CTA with link', () => {
    const p = page();
    const phone = buildComponent(p, { type: 'phone', x: 0, y: 0 }, flowr);
    expect(phone.inner).toEqual({ x: 26, y: 66, width: 338, height: 736 });
    const nav = buildComponent(p, { type: 'navbar', x: 0, y: 100, width: 1200, items: ['A', 'B'], text: 'Acme', link: 'https://acme.test' }, flowr);
    expect(nav.bounds.width).toBe(1200);
    const brand = p.shapes.find((s) => (s.content ?? '') === 'Acme')!;
    expect(brand.fontFamily).toBe(flowr.fonts.display);
    expect(brand.fontWeight).toBe(flowr.weights.heading);
    const linked = p.shapes.filter((s) => s.canvasStyleExt?.link === 'https://acme.test');
    expect(linked.length).toBe(1);
    expect(linked[0].canvasStyleExt?.fill).toBe(flowr.colors.ink);
  });

  it('every component type builds without throwing; a different system changes the colours', () => {
    const p = page();
    for (const type of COMPONENT_TYPES) {
      const res = buildComponent(p, { type, x: 0, y: 0, text: type, items: ['One', 'Two'] }, flowr);
      expect(res.ids.length).toBeGreaterThan(0);
    }
    expect(p.shapes.length).toBeGreaterThan(20);
    const dark = themeFromTokens({ theme: 'dark', colors: { ground: '#101010', surface: '#1b1b1b', accent: '#4FA3FF', ink: '#f2f2f2' } }, 'dev-dark');
    const p2 = page();
    const b = buildComponent(p2, { type: 'button', x: 0, y: 0, text: 'Go' }, dark);
    const shape = p2.shapes.find((s) => s.id === b.ids[0])!;
    expect(shape.canvasStyleExt?.fill).toBe('#f2f2f2'); // primary = the system's ink
    const ba = buildComponent(p2, { type: 'button', x: 0, y: 0, text: 'Go', variant: 'accent' }, dark);
    expect(p2.shapes.find((s) => s.id === ba.ids[0])!.canvasStyleExt?.fill).toBe('#4FA3FF');
    expect(dark.fonts.display).toBe('serif');
  });

  it('rejects unknown component types and bad coordinates', () => {
    const p = page();
    expect(() => buildComponent(p, { type: 'carousel' as never, x: 0, y: 0 }, flowr)).toThrow(/Unknown component/);
    expect(() => buildComponent(p, { type: 'button', x: undefined as never, y: 0 }, flowr)).toThrow(/numeric x and y/);
  });

  it('resolveDesignTheme falls back to the bundled flowr tokens when the vault has no design folder', () => {
    const t = resolveDesignTheme('/nonexistent-vault-dir');
    expect(t.slug).toBe('flowr');
    expect(t.colors.accent.toUpperCase()).toBe('#E85A1F');
    expect(t.colors.ground.toUpperCase()).toBe('#F2F2F0');
  });
});
