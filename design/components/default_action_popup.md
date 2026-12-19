# Spec: Default Action Popup

> Comprehensive design specification for application action popups, modals, and confirmation dialogs (Sign Out, Delete Account, New Space, Download Instructions). Guarantees unified visual chrome, overlay behavior, typography, input fields, custom checkboxes, and button pairings.

---

## Architecture & Layout Overview

An Action Popup consists of 5 core visual layers:
1. **Backdrop Overlay**: Screen-filling fixed backdrop with subtle blur.
2. **Card Container (Chrome)**: System-tinted modal surface with 24px rounded corners and elevated depth shadow.
3. **Header Block**: 44px circular icon container alongside serif display title.
4. **Content / Form Area**: Body copy, inputs (with hover border highlights), and custom checkboxes.
5. **Footer Action Row**: Standardized Cancel pill paired with Primary/Destructive Action button.

---

## 1. Backdrop Overlay

| Property | Value | Tailwind Classes |
| :--- | :--- | :--- |
| **Position & Z-Index** | Fixed inset-0, `z-[200]` | `fixed inset-0 z-[200]` |
| **Alignment** | Centered flex container | `flex items-center justify-center` |
| **Background Fill** | `bg-overlay` (`rgba(0, 0, 0, 0.55)`) | `bg-overlay` |
| **Blur Effect** | Soft backdrop blur | `backdrop-blur-sm` |

---

## 2. Card Container (Chrome)

| Property | Value | Tailwind Classes |
| :--- | :--- | :--- |
| **Background** | System color (`var(--sys-color)`: `#1E1E1D` in dark, `#e1e1e2` in light) | `bg-[var(--sys-color)]` |
| **Border** | `1px solid var(--bone-10)` | `border border-[var(--bone-10)]` |
| **Border Radius** | `var(--radius-big)` (24px) | `rounded-[var(--radius-big)]` |
| **Shadow** | Extra-large drop shadow | `shadow-2xl` |
| **Padding** | `24px` (`p-6`) | `p-6` |
| **Width Variations** | Compact: `380px`, Medium: `420px`, Wide: `460px` | `w-[380px]`, `w-[420px]`, `w-[460px]` |

---

## 3. Header Block & Icon Circles

### Neutral Action Header (Sign Out, General Modals)

```tsx
<div className="flex items-center gap-3 mb-4">
  <div className="w-11 h-11 rounded-full bg-[var(--bone-10)] border border-[var(--bone-15)] flex items-center justify-center flex-shrink-0">
    <LogOut strokeWidth={1.8} className="w-[19px] h-[19px] text-[var(--bone-90)]" />
  </div>
  <h2 className="font-display font-normal text-[22px] leading-tight text-[var(--bone-100)]">
    Sign out of Flowr?
  </h2>
</div>
```

### Destructive Action Header (Delete Account, Warning Modals)

```tsx
<div className="flex items-center gap-3 mb-4">
  <div className="w-11 h-11 rounded-full bg-danger/10 border border-danger/30 flex items-center justify-center flex-shrink-0">
    <AlertTriangle strokeWidth={1.8} className="w-[19px] h-[19px] text-danger" />
  </div>
  <h2 className="font-display font-normal text-[22px] leading-tight text-[var(--bone-100)]">
    Delete Account
  </h2>
</div>
```

### Header Specifications

- **Icon Circle Dimensions**: `44px x 44px` (`w-11 h-11`), `rounded-full`.
- **Neutral Icon Circle**: `bg-[var(--bone-10)] border border-[var(--bone-15)]`, icon color `text-[var(--bone-90)]`.
- **Destructive Icon Circle**: `bg-danger/10 border border-danger/30`, icon color `text-danger`.
- **Icon Sizing**: `19px x 19px` (`w-[19px] h-[19px]`), `strokeWidth={1.8}`.
- **Title Typography**: Font: `font-display` (Serif/Literata), Weight: 400 (`font-normal`), Size: 22px (`text-[22px]`), Line height: tight (`leading-tight`), Color: `text-[var(--bone-100)]`.

---

## 4. Content, Inputs & Checkboxes

### Body Text

- Secondary copy: `text-sm leading-relaxed text-[var(--bone-60)]`
- Emphasized copy line: `text-sm font-semibold text-[var(--bone-100)] mt-2`

### Form Input Fields

```tsx
<input
  type="text"
  value={inputValue}
  onChange={(e) => setInputValue(e.target.value)}
  className="w-full h-10 px-3.5 bg-[var(--app-background)] border border-[var(--bone-15)] rounded-[var(--radius-regular)] text-sm text-[var(--bone-100)] placeholder-[var(--bone-60)] hover:border-[var(--bone-30)] focus:outline-none focus:border-[var(--brand-blue)] transition-colors"
  placeholder="Placeholder text"
/>
```

- **Height & Radius**: `h-10`, `rounded-[var(--radius-regular)]` (12px).
- **Background**: `bg-[var(--app-background)]` (#1b1b1a in dark).
- **Border**: `1px solid var(--bone-15)` idle, shifts to `var(--bone-30)` on hover (`hover:border-[var(--bone-30)]`), and `var(--brand-blue)` on focus.

### Custom Checkbox Component

```tsx
<div
  onClick={() => setChecked(v => !v)}
  className="flex items-center gap-3 mt-4 cursor-pointer select-none"
>
  <div className={cn(
    "w-[18px] h-[18px] rounded-[4px] border flex items-center justify-center flex-shrink-0 transition-colors duration-200 ease-in-out",
    checked
      ? "bg-[var(--brand-blue)] border-transparent"
      : "bg-[var(--bone-6)] border-[var(--bone-30)] hover:border-[var(--bone-70)] hover:bg-[var(--app-dark)]"
  )}>
    {checked && <Check strokeWidth={3} className="w-[12px] h-[12px] text-white" />}
  </div>
  <span className="text-sm leading-[1.35] text-[var(--bone-70)]">
    Checkbox Label Text
  </span>
</div>
```

- **Unchecked Box**: `w-[18px] h-[18px]`, `rounded-[4px]`, `bg-[var(--bone-6)]`, `border border-[var(--bone-30)]`. Hover: `hover:border-[var(--bone-70)] hover:bg-[var(--app-dark)]`.
- **Checked Box**: `bg-[var(--brand-blue)]`, `border-transparent`. Icon: `Check` with `strokeWidth={3} text-white`.

---

## 5. Footer Button Layouts

### Standard Right-Aligned Footer (New Space, Delete Account)

```tsx
<div className="flex justify-end gap-2.5 mt-6">
  <button onClick={closeModal} className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-[var(--bone-6)] border border-[var(--bone-15)] text-sm font-semibold text-[var(--bone-100)] hover:bg-[var(--bone-12)] transition-colors">
    Cancel
  </button>
  <button onClick={handleAction} className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-[var(--brand-blue)] text-white text-sm font-semibold transition-all hover:brightness-110" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 2px 8px rgba(0,0,0,0.25)' }}>
    Create
  </button>
</div>
```

### Full-Width Equal Split Footer (Sign Out Dialog)

```tsx
<div className="flex gap-2.5 mt-6">
  <button onClick={onClose} className="flex-1 py-2.5 rounded-[var(--radius-regular)] bg-[var(--bone-6)] border border-[var(--bone-15)] text-sm font-semibold text-[var(--bone-100)] hover:bg-[var(--bone-12)] transition-colors">
    Cancel
  </button>
  <button onClick={confirm} className="flex-1 py-2.5 rounded-[var(--radius-regular)] bg-danger text-white text-sm font-semibold transition-all hover:brightness-110" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.15), 0 2px 8px rgba(0,0,0,0.25)' }}>
    Sign out
  </button>
</div>
```

---

## Design Rules Summary

1. **Card Surface**: Always `bg-[var(--sys-color)]` (#1E1E1D in dark) with `shadow-2xl` and `rounded-[var(--radius-big)]` (24px).
2. **Backdrop**: `bg-overlay backdrop-blur-sm`.
3. **Buttons**: Corner radius is ALWAYS `var(--radius-regular)` (12px) for buttons. Cancel buttons use `bone-6` fill with `bone-12` hover. Action buttons (blue or red) MUST have the `inset 0 1px 0` top highlight and soft drop shadow.
4. **Text Inputs**: Fill is `--app-background` with subtle border hover highlight.
5. **Checkboxes**: Use custom `18px` rounded-rect boxes (`rounded-[4px]`). Checked state is solid brand-blue with white checkmark.
