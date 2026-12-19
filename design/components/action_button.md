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
| **Highlight & Shadow** | Top inner highlight (`rgba(255,255,255,0.18)`), 8px drop shadow (`rgba(0,0,0,0.25)`) | `boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 2px 8px rgba(0,0,0,0.25)'` |
| **Hover State** | Brightness boost 110% | `hover:brightness-110` |
| **Disabled State** | Opacity 50%, Pointer events none | `disabled:opacity-50 disabled:pointer-events-none` |
| **Transitions** | Smooth all property transitions | `transition-all` |

### Primary Action Example Code

```tsx
<button
  onClick={handleCreate}
  disabled={!name.trim()}
  className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-[var(--brand-blue)] text-white text-sm font-semibold transition-all hover:brightness-110 disabled:opacity-50 disabled:pointer-events-none"
  style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 2px 8px rgba(0,0,0,0.25)' }}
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
| **Highlight & Shadow** | Top inner highlight (`rgba(255,255,255,0.15)`), 8px drop shadow (`rgba(0,0,0,0.25)`) | `boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.15), 0 2px 8px rgba(0,0,0,0.25)'` |
| **Hover State** | Brightness boost 110% | `hover:brightness-110` |
| **Disabled State** | Opacity 50%, Cursor not-allowed | `disabled:opacity-50 disabled:cursor-not-allowed` |
| **Transitions** | Smooth all property transitions | `transition-all` |

### Destructive Action Example Code

```tsx
<button
  onClick={handleDelete}
  disabled={!isMatch || isDeleting}
  className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-danger text-white text-sm font-semibold flex items-center gap-2 transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
  style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.15), 0 2px 8px rgba(0,0,0,0.25)' }}
>
  {isDeleting ? 'Deleting...' : 'Delete Account'}
</button>
```

## Design Rules

1. **Top Border Highlight**: Primary & destructive buttons MUST include the inset light top highlight (`inset 0 1px 0 rgba(255,255,255,0.15~0.18)`), which gives buttons a tactile, 3D modern finish.
2. **Soft Shadow**: Drop shadow of `0 2px 8px rgba(0,0,0,0.25)` adds depth against modal cards.
3. **Corner Radius**: Always `var(--radius-regular)` (12px), matching cancel pills. Never use pill shapes (24px) for rectangular modal buttons.
