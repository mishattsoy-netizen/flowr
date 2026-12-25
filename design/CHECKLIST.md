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

## Popups & menus (see `design/components/options_popup.md`)

- [ ] Shell is `flowr-menu` with no ad-hoc bg/radius/shadow/padding on the root
- [ ] Rows use `.flowr-menu-item`, sections `MenuSection`, search `MenuSearch`, drill-in `MenuBackHeader`; selected marker is `flowr-menu-check` (blue)
- [ ] `usePopupLayer` (opening this popup closes any other), `useEscapeClose`, `usePopupPresence`/`usePresenceValue` + `data-popup-state` on the root
- [ ] Hover submenus use `useHoverSubmenu` (90 ms open intent, 150 ms close grace, instant sibling switch)
- [ ] No transition on hover/selected states; outside-click overlay only while open
