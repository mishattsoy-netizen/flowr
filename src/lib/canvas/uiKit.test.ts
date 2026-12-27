import { describe, it, expect } from 'vitest';
import { buildComponent, COMPONENT_TYPES } from './uiKit';
import { boundLabelOf, type AgentPage } from './agentOps';
import { themeFromTokens, resolveDesignTheme, FLOWR_FALLBACK_TOKENS } from './designTheme';

const flowr = themeFromTokens(FLOWR_FALLBACK_TOKENS, 'flowr', 'Flowr');
const page = (): AgentPage => ({ id: 'p1', name: 'Page 1', shapes: [], bindings: [] });

describe('uiKit components — themed by the app design system (flowr dark)', () => {
  it('button: blue action fill, white text, control radius 8, medium sans label, link, one group', () => {
    const p = page();
    const res = buildComponent(p, { type: 'button', x: 100, y: 100, text: 'Get started', link: 'https://flowr.local', variant: 'primary' }, flowr);
    const shape = p.shapes.find((s) => s.id === res.ids[0])!;
    expect(shape.shapeKind).toBe('rect');
    expect(shape.canvasStyleExt?.fill).toBe(flowr.colors.blue); // #2A78D6 action blue
    expect(shape.canvasStyleExt?.link).toBe('https://flowr.local');
    expect(shape.canvasStyleExt?.cornerRadius).toBe(flowr.radii.control); // 8
    expect(shape.canvasStyleExt?.stroke).toBe('transparent');
    expect(shape.canvasStyleExt?.shadow).toBeUndefined();
    const label = boundLabelOf(p, shape.id)!;
    expect(label.content).toBe('Get started');
    expect(label.fontWeight).toBe(flowr.weights.medium);
    expect(label.fontFamily).toBe(flowr.fonts.body);
    expect(label.canvasStyleExt?.stroke).toBe(flowr.colors.onBlue);
    expect(res.bounds.height).toBe(36);
    expect(p.shapes.every((s) => s.groupId === res.groupId)).toBe(true);
  });

  it('secondary button is a neutral bone-10 fill with NO stroke; accent button uses the rare accent', () => {
    const p = page();
    const sec = buildComponent(p, { type: 'button', x: 0, y: 0, text: 'Secondary', variant: 'secondary' }, flowr);
    const secShape = p.shapes.find((s) => s.id === sec.ids[0])!;
    expect(secShape.canvasStyleExt?.fill).toBe(flowr.colors.rule10);
    expect(secShape.canvasStyleExt?.stroke).toBe('transparent');
    expect(boundLabelOf(p, secShape.id)!.canvasStyleExt?.stroke).toBe(flowr.colors.ink);
    const acc = buildComponent(p, { type: 'button', x: 0, y: 0, text: 'Accent', variant: 'accent' }, flowr);
    const accShape = p.shapes.find((s) => s.id === acc.ids[0])!;
    expect(accShape.canvasStyleExt?.fill).toBe(flowr.colors.accent);
    expect(boundLabelOf(p, accShape.id)!.canvasStyleExt?.stroke).toBe(flowr.colors.onAccent);
  });

  it('card is flat mono (surface + rule-10 hairline, radius 12, no shadow)', () => {
    const p = page();
    const card = buildComponent(p, { type: 'card', x: 0, y: 0 }, flowr);
    const cardShape = p.shapes.find((s) => s.id === card.ids[0])!;
    expect(cardShape.canvasStyleExt?.fill).toBe(flowr.colors.surface);
    expect(cardShape.canvasStyleExt?.stroke).toBe(flowr.colors.rule10);
    expect(cardShape.canvasStyleExt?.cornerRadius).toBe(flowr.radii.card);
    expect(cardShape.canvasStyleExt?.shadow).toBeUndefined();
  });

  it('chips and tabs are rounded squares (radius 6 / 10), never fully round; selected chip is blue-soft', () => {
    const p = page();
    const chip = buildComponent(p, { type: 'chip', x: 0, y: 0, text: 'Draft' }, flowr);
    const chipShape = p.shapes.find((s) => s.id === chip.ids[0])!;
    expect(chipShape.canvasStyleExt?.cornerRadius).toBe(flowr.radii.chip);
    expect(chipShape.canvasStyleExt?.stroke).toBe('transparent');
    expect(chip.bounds.height).toBe(24);
    const sel = buildComponent(p, { type: 'chip', x: 0, y: 0, text: 'On', variant: 'primary' }, flowr);
    const selShape = p.shapes.find((s) => s.id === sel.ids[0])!;
    expect(selShape.canvasStyleExt?.fill).toBe(flowr.colors.blueSoft);
    expect(selShape.canvasStyleExt?.stroke).toBe(flowr.colors.blue);
    const tabs = buildComponent(p, { type: 'tabs', x: 0, y: 0, items: ['To do', 'Done'] }, flowr);
    const track = p.shapes.find((s) => s.id === tabs.ids[0])!;
    expect(track.canvasStyleExt?.cornerRadius).toBe(flowr.radii.strip);
  });

  it('browser frame returns an inner box below the panel chrome; phone returns an inner screen box', () => {
    const p = page();
    const br = buildComponent(p, { type: 'browser', x: 0, y: 0, width: 1280, height: 800, text: 'https://flowr.local' }, flowr);
    const frame = p.shapes.find((s) => s.id === br.ids[0])!;
    expect(frame.canvasStyleExt?.cornerRadius).toBe(flowr.radii.card);
    expect(br.inner).toEqual({ x: 1, y: 45, width: 1278, height: 754 });
    const phone = buildComponent(p, { type: 'phone', x: 0, y: 0 }, flowr);
    const bezel = p.shapes.find((s) => s.id === phone.ids[0])!;
    expect(bezel.canvasStyleExt?.fill).toBe(flowr.colors.appDark);
    expect(phone.inner).toEqual({ x: 26, y: 64, width: 338, height: 740 });
  });

  it('navbar: blue mark, serif brand (weight 400), sans links and a blue CTA with link', () => {
    const p = page();
    const nav = buildComponent(p, { type: 'navbar', x: 0, y: 100, width: 1200, items: ['A', 'B'], text: 'Flowr', link: 'https://flowr.test' }, flowr);
    expect(nav.bounds.width).toBe(1200);
    const brand = p.shapes.find((s) => (s.content ?? '') === 'Flowr')!;
    expect(brand.fontFamily).toBe(flowr.fonts.display);
    expect(brand.fontWeight).toBe(flowr.weights.heading);
    const linked = p.shapes.filter((s) => s.canvasStyleExt?.link === 'https://flowr.test');
    expect(linked.length).toBe(1);
    expect(linked[0].canvasStyleExt?.fill).toBe(flowr.colors.blue);
  });

  it('every component type builds; another system changes the colours; unknown component throws', () => {
    const p = page();
    for (const type of COMPONENT_TYPES) {
      const res = buildComponent(p, { type, x: 0, y: 0, text: type, items: ['One', 'Two'] }, flowr);
      expect(res.ids.length).toBeGreaterThan(0);
    }
    expect(p.shapes.length).toBeGreaterThan(20);
    const dark = themeFromTokens({ theme: 'dark', colors: { ground: '#101010', surface: '#1b1b1b', accent: '#4FA3FF', ink: '#f2f2f2' } }, 'custom-dark');
    const p2 = page();
    const b = buildComponent(p2, { type: 'button', x: 0, y: 0, text: 'Go' }, dark);
    expect(p2.shapes.find((s) => s.id === b.ids[0])!.canvasStyleExt?.fill).toBe('#2A78D6'); // default brand blue unless token overrides
    expect(() => buildComponent(p, { type: 'carousel' as never, x: 0, y: 0 }, flowr)).toThrow(/Unknown component/);
    expect(() => buildComponent(p, { type: 'button', x: undefined as never, y: 0 }, flowr)).toThrow(/numeric x and y/);
  });

  it('resolveDesignTheme falls back to the bundled flowr app tokens (dark) when the vault has no design folder', () => {
    const t = resolveDesignTheme('/nonexistent-vault-dir');
    expect(t.slug).toBe('flowr');
    expect(t.theme).toBe('dark');
    expect(t.colors.accent.toUpperCase()).toBe('#E48921');
    expect(t.colors.ground.toUpperCase()).toBe('#141413');
  });
});
