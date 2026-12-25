# Spec: Popups & Menus (unified system)

One shell and one behaviour for **every** floating popup in Flowr — context menus, dropdowns,
pickers, hover popups, drill-in menus. This replaces the old `popup_glass` spec. New code must
use this. `popup-glass-small` / `popup-glass-big` / `popup-item` are legacy aliases (they share
the base rule) and must not be used in new code.

## Shell

- Class: `flowr-menu`. The base rule in `src/app/globals.css` owns layout, gap, padding, panel
  background, border, radius, shadow and colour from `--menu-*` tokens.
- Never add `bg-panel`, `rounded-xl`, `shadow-lg`, `p-2` etc. on a `flowr-menu` root — extra
  classes on the root cause drift.
- Position: `fixed` with coordinates taken from the trigger; portal to `document.body` when the
  popup would be clipped by a scroller or sit in a lower stacking context. If the anchor lives
  in a container painted under a sibling strip (e.g. the composer under the floating chat
  header), raise the anchor wrapper (`relative z-30`), not the popup.
- Z scale: menus 50–70, settings/picker popovers 520, overlays 9998+.
- Max height: short menus auto-size; long lists cap at 240–320px and scroll inside `ScrollFade`.

## Rows and pieces (from `@/components/ui/menu`)

| Piece | Use |
| :--- | :--- |
| Row | `.flowr-menu-item` — hover = highlight, instant, no transition |
| Danger row | `.flowr-menu-item-danger` |
| Selected marker | `<Check className="flowr-menu-check" strokeWidth={2.4} />` — blue `--menu-check` (#4DA3FF) on the right. Never grey, never another blue |
| Section header | `<MenuSection>` (`.flowr-menu-label`) — no hand-rolled uppercase/letter-spacing headers |
| Divider | `<div className="flowr-menu-divider" />` |
| Search | `<MenuSearch autoFocus … />` at the top of the popup |
| Drill-in header | `<MenuBackHeader title="…" onBack={…} />` — full-width row; clicking anywhere on the row goes back |
| "Show more" | `<MenuMore>` — increments the list in place instead of endless scrolling |
| Shortcut keycap | `text-[var(--bone-35)]` — dimmed. `--bone-45` does not exist |
| Scroll | `<ScrollFade className="flowr-menu-scroll overflow-y-auto">` |
| Submenu chevron | `ChevronRight` at `w-3.5 h-3.5 opacity-70` |
| In-row chip button (close X, vault “⋮”) | `.chip-btn` — 22×22 in a 30px row, right end, **4px inset on every side**; radius follows the inset (4px inset → 5px radius; bigger inset → bigger radius). Never a separate pill outside the row |

## Behaviour — every popup

- **One popup at a time:** `usePopupLayer(open, onClose)`. Opening any popup closes every other
  open popup. Submenus that belong to the same popup do **not** claim a layer.
- **Escape:** `useEscapeClose(open, onClose)`. With a hover submenu open, Esc closes the submenu
  first and a second Esc closes the popup. Never add a second keydown listener.
- **Open/close animation:** `const presence = usePopupPresence(open)`; render while
  `presence.mounted`, put `data-popup-state={presence.state}` on the root. Add
  `data-popup-dir="up"` when the popup is anchored above its trigger so it rises from below.
  When the position depends on a trigger rect use `usePresenceValue(open ? pos : null)` so the
  position survives the closing animation. Never hand-roll `animate-in fade-in zoom-in-95`, and
  never animate hover or row states.
- **Side submenu geometry (one rule everywhere — composer model picker, vault options, table settings, context menus):** the submenu overlaps the parent menu's side edge by **4px** (`left = parent.right - 4`, flipped to `parent.left + 4 - width` when there is no room) and its top lines up with the **triggering row's top − 4px** (`row.top - 4`), clamped inside the viewport. Submenu width is content-sized with `min-w-[160px]` — never the parent menu's width.
- **Only existing tokens:** the bone scale is `--bone-2/3/5/6/10/12/15/30/35/60/70/90/100` (plus `--bone-4` is NOT defined). An undefined `var(--bone-XX)` in `border-*` or `text-*` falls back to `currentColor`, which reads as a **full white border** on dark. Cards/popovers: outer border `--bone-12` (same as `.flowr-menu`), inner preview cards `--bone-6`, meta/info rows `--bone-35` (dim), titles `--bone-100`.
- **Adapt references, never copy them 1:1:** a reference mock gives the layout idea; the implementation must use OUR system — popup shell tokens (radius `--menu-radius`, `--app-panel`, border `--bone-12`, `--popup-shadow-color`), our primary action button (brand-blue `btn-pop`, never an inverted white pill), our semantic palette (`TONES` / `BUDGET_COLORS` / `BudgetBar`), our type scale and lowercase `k` token format (`formatTokens`). No raw hex colours or foreign pill styles from the mock.
- **Trigger stays lit:** any button that opens a popup on click keeps its active highlight (`bg-[var(--bone-10)]`, label/icon at `bone-100`; toggled filter chips use the blue on-state) for as long as its popup is open — never only while hovered.
- **Never clipped:** every popup (menus, pickers, floating toolbars, slash/mention menus, table chrome) is rendered in a portal on `document.body` — a popup inside a split column or editor container will be clipped or offset by it.
- **Hover submenus:** `useHoverSubmenu` — 90 ms open-intent delay, 150 ms close grace (hover
  bridge so the pointer can cross from the parent row into the submenu), instant switch when a
  sibling submenu is already open. Click and keyboard still work. (WCAG 1.4.13 hoverable +
  persistent.)
- **Outside click:** an overlay `fixed inset-0` rendered only while the popup is actually open
  (not while closing), or `useFloatingDismiss`. An overlay left in place during the closing
  animation must not stay clickable.
- **Radix popovers** (task inspector, memory date picker, brain details): keep Radix for its
  accessibility and style the content with `flowr-menu`. Do not build new popups on Radix.

## Recipe for a new popup

```tsx
const [open, setOpen] = useState(false)
const presence = usePopupPresence(open)
useEscapeClose(open, () => setOpen(false))
usePopupLayer(open, () => setOpen(false))

<button onClick={() => setOpen(v => !v)} aria-expanded={open}>Trigger</button>
{presence.mounted && (
  <div className="flowr-menu fixed z-[520]" data-popup-state={presence.state} style={{ left, top }}>
    <MenuSearch value={q} onChange={setQ} placeholder="Search…" />
    <MenuSection>Section</MenuSection>
    <button className="flowr-menu-item">
      Item
      {selected && <Check className="flowr-menu-check ml-auto" strokeWidth={2.4} />}
    </button>
  </div>
)}
```

## New page / section checklist

- Reuse a primitive from `design/components/` before inventing one; if a genuinely new pattern is
  needed, add a spec entry in `design/components/` in the same change.
- Tokens only (`--bone-*`, `--app-*`, `--menu-*`, `--radius-*`); no raw hex, no magic px except
  documented optical values. Spacing on the 4/8 scale.
- Page chrome: follow `design/components/page_header.md`; one primary action per screen (blue
  `.btn-pop`), everything else secondary.
- Hover and selected states are **highlights** (`--hover-bg`, `--bone-6`) — never a darker block.
  Selection/check markers use `--menu-check`.
- Every state is designed: empty (what this is + one action), loading (`Skeleton`), error
  (honest message + retry), disabled visibly disabled.
- Type: one family per role from `design/TYPOGRAPHY.md`; body ≈ 16px in reading surfaces,
  13.5px in menus.
- Run `design/CHECKLIST.md` before claiming a UI change is done.
