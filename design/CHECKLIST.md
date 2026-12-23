# UI PR checklist

## Style
- [ ] Only design tokens (color, spacing, radii, type scale) — no raw hex or magic px
- [ ] Uses existing primitives documented in `design/components/`
- [ ] Light and dark both checked
- [ ] Sentence case; no marketing copy, no placeholder lorem
- [ ] Spacing deliberate and consistent with the surrounding screen's rhythm

## States
- [ ] Empty state: what this is + one action
- [ ] Loading state: skeleton/spinner consistent with existing loading patterns
- [ ] Error state: honest message, retry where possible
- [ ] Destructive actions confirm; disabled states are visibly disabled

## Behavior
- [ ] Keyboard reachable, focus visible
- [ ] No layout shift on load; no horizontal scroll at narrow widths
- [ ] Hover / active / selected states use the existing navigation state colors
- [ ] Popup scroll lists use `ScrollFade` (fade at clipped edges, no hard cut / divider above footers or under search fields)
