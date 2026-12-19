# Spec: Cancel Button (Pill)

> Standardized specification for neutral cancel buttons / pills used in modal footers and popup dialogs.

## Visual Properties

| Property | Value | Tailwind Classes / CSS |
| :--- | :--- | :--- |
| **Idle Background** | `var(--bone-6)` | `bg-[var(--bone-6)]` |
| **Idle Border** | `1px solid var(--bone-15)` | `border border-[var(--bone-15)]` |
| **Idle Text Color** | `var(--bone-100)` (#eeeee8 in dark) | `text-[var(--bone-100)]` |
| **Hover Background** | `var(--bone-12)` | `hover:bg-[var(--bone-12)]` |
| **Hover Text Color** | `var(--bone-100)` | `text-[var(--bone-100)]` |
| **Border Radius** | `var(--radius-regular)` (12px) | `rounded-[var(--radius-regular)]` |
| **Padding** | `10px 20px` (`px-5 py-2.5`) | `px-5 py-2.5` |
| **Typography** | Font: DM Sans (`font-sans`), Size: 14px (`text-sm`), Weight: SemiBold (`font-semibold`) | `text-sm font-semibold` |
| **Disabled State** | `50% opacity` | `disabled:opacity-50` |
| **Transitions** | Background color transition | `transition-colors` |

## Technical Framework

```tsx
<button
  onClick={onClose}
  disabled={busy}
  className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-[var(--bone-6)] border border-[var(--bone-15)] text-sm font-semibold text-[var(--bone-100)] hover:bg-[var(--bone-12)] transition-colors disabled:opacity-50"
>
  Cancel
</button>
```

For 50/50 split modal footers, substitute `px-5` with `flex-1`:

```tsx
<button
  onClick={onClose}
  disabled={busy}
  className="flex-1 py-2.5 rounded-[var(--radius-regular)] bg-[var(--bone-6)] border border-[var(--bone-15)] text-sm font-semibold text-[var(--bone-100)] hover:bg-[var(--bone-12)] transition-colors disabled:opacity-50"
>
  Cancel
</button>
```

## Logic & Constraints

- **Never** use `--radius-big` (24px) on cancel buttons; 12px (`var(--radius-regular)`) maintains a subtly rounded rectangular shape matching action buttons.
- **Never** use high-opacity white or solid fills for neutral cancel actions.
