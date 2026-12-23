# Spec: Scroll Fade (popup lists)

> Design-system rule (2026-12-23). Popup lists must never end in a hard cut or a divider line where
> rows are clipped — content fades out at the edge instead. Applies to every popup / menu with a
> scrollable list: fullscreen "+" popup, column "+" picker, chat history, model picker, launcher,
> agent preset / chat plus menus, slash + mention menus, block options, icon / path pickers,
> task context submenus.

---

## Rule

1. **No sharp cut inside a popup.** A list that clips (max-height + overflow) fades its top and/or
   bottom edge where content is hidden; the popup surface stays solid behind it.
2. **Fade only where content is hidden.** No fade at the top when scrolled to the top; no fade at the
   bottom when scrolled to the end; no fade at all when the list is not scrollable.
3. **No section divider lines between a scroll list and its header / footer.** Search bars float
   above the list with spacing (`mb-1`); footers ("All chats…", Refresh, "Show fewer") sit directly
   after the list — the fade carries the separation. Hard `border-t` / `popup-divider` lines inside a
   popup with a scrolling list are not allowed.
4. **Fade length: 18px** (row height is ~30px, so a clipped row dissolves instead of being sliced).

---

## Implementation

Component: `src/components/ui/ScrollFade.tsx` (`<ScrollFade>` wraps the scroll container; pass the
same `max-h-* overflow-y-auto` classes you would put on a plain `div`).

- CSS `mask-image` on the scroll element itself — works on any popup background, no overlay colour
  matching. `transparent 0 → #000 18px` when scrolled away from the top; `#000 calc(100% - 18px) →
  transparent 100%` when more content is below.
- State updates on scroll, resize (ResizeObserver) and content changes (MutationObserver), so
  expanding a list or filtering search results re-evaluates the edges.
- `innerRef` exposes the scroll element when a caller needs `scrollIntoView` on the active row
  (launcher search list).

```tsx
<ScrollFade className="flex max-h-[244px] flex-col gap-[1px] overflow-y-auto">
  {rows.map(renderRow)}
</ScrollFade>
```

---

## Do / Don't

| Do | Don't |
|----|-------|
| `<ScrollFade className="max-h-[300px] overflow-y-auto">` around the list | `<div className="max-h-[300px] overflow-y-auto">` |
| Footer button right after the list (fade handles the edge) | `<div className="popup-divider" />` or `border-t` above the footer |
| Search field in its own block with `mb-1` | `border-b` under the search field inside the popup |
| Keep `flowr-menu` / `popup-glass-small` surface + `flowr-menu-item` rows | Custom row styles per popup |
