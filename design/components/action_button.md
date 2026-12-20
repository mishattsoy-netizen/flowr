# Spec: Action Button (Primary / Destructive)

> Standardized specification for solid primary action buttons (Create, Save, Confirm) and destructive action buttons (Delete, Sign Out) in popups and dialogs. Features a top light border highlight and soft drop shadow.

## Primary Action Variant (Create / Save / Confirm)

| Property | Value | Tailwind / CSS |
| :--- | :--- | :--- |
| **Background Color** | `var(--brand-blue)` (#2A78D6) | `bg-[var(--brand-blue)]` |
| **Text Color** | `#FFFFFF` | `text-white` |
| **Border Radius** | `var(--radius-regular)` (12px) | `rounded-[var(--radius-regular)]` |
| **Padding** | `10px 20px` (`px-5 py-2.5`) | `px-5 py-2.5` |
| **Typography** | Font: DM Sans, Size: 14px (`text-sm`), Weight: SemiBold (`font-semibold`) | `text-sm font-semibold` |
| **Highlight & Shadow** | Shared `.btn-pop` class (globals.css): top inner highlight `rgba(255,255,255,0.15)`, faint bottom inner edge `rgba(0,0,0,0.08)`, soft drop shadow `0 1px 2px rgba(0,0,0,0.26), 0 2px 5px -1px rgba(0,0,0,0.14)` | add `btn-pop` to the className — never an inline `boxShadow` |
| **Hover State** | Brightness boost 110% | `hover:brightness-110` |
| **Disabled State** | Opacity 50%, Pointer events none | `disabled:opacity-50 disabled:pointer-events-none` |
| **Transitions** | Smooth all property transitions | `transition-all` |

### Primary Action Example Code

```tsx
<button
  onClick={handleCreate}
  disabled={!name.trim()}
  className="btn-pop px-5 py-2.5 rounded-[var(--radius-regular)] bg-[var(--brand-blue)] text-white text-sm font-semibold transition-all hover:brightness-110 disabled:opacity-50 disabled:pointer-events-none"
>
  Create
</button>
```

---

## Destructive Action Variant (Delete / Sign Out / Remove)

| Property | Value | Tailwind / CSS |
| :--- | :--- | :--- |
| **Background Color** | `bg-danger` (`--color-danger` #b8433c) | `bg-danger` |
| **Text Color** | `#FFFFFF` | `text-white` |
| **Border Radius** | `var(--radius-regular)` (12px) | `rounded-[var(--radius-regular)]` |
| **Padding** | `10px 20px` (`px-5 py-2.5`) | `px-5 py-2.5` |
| **Typography** | Font: DM Sans, Size: 14px (`text-sm`), Weight: SemiBold (`font-semibold`) | `text-sm font-semibold` |
| **Highlight & Shadow** | Same shared `.btn-pop` class as primary (one recipe for both colours) | add `btn-pop` to the className |
| **Hover State** | Brightness boost 110% | `hover:brightness-110` |
| **Disabled State** | Opacity 50%, Cursor not-allowed | `disabled:opacity-50 disabled:cursor-not-allowed` |
| **Transitions** | Smooth all property transitions | `transition-all` |

### Destructive Action Example Code

```tsx
<button
  onClick={handleDelete}
  disabled={!isMatch || isDeleting}
  className="btn-pop px-5 py-2.5 rounded-[var(--radius-regular)] bg-danger text-white text-sm font-semibold flex items-center gap-2 transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
>
  {isDeleting ? 'Deleting...' : 'Delete Account'}
</button>
```

## Design Rules

1. **3D lift**: every SOLID blue (`bg-[var(--brand-blue)]`) or red (`bg-[#c2493f]` / `bg-[#E5484D]` / `bg-danger`) action button MUST carry the shared `btn-pop` class (globals.css): a soft highlight on the top inner edge, a faint dark bottom inner edge and a small shadow underneath. It is subtle (barely visible), never a glow or a large shadow — do not re-tune it per button or use inline `boxShadow`.
2. **Scope**: action buttons only (New page, Save, Send, Run once, Delete, Compress now, popup footer buttons, link card "Open"…). Toggle/selected states (switch, checkbox, segmented/selected pills, calendar day) stay flat without `btn-pop`.
3. **Corner Radius**: Always `var(--radius-regular)` (12px), matching cancel pills. Never use pill shapes (24px) for rectangular modal buttons.
