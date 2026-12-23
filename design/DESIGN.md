# Flowr — Visual Style & Branding Reference
> editorial serifs and minimal layouts over warm glassmorphic bone

Welcome to the definitive branding reference for **Flowr**. This document outlines the visual DNA of the application—combining typography contrast, dark-first bone color tones, instant interactive responses, and clean layout geometry. Use this reference to ensure visual consistency in the app and to build a beautiful marketing landing page.

---

## 1. Visual Philosophy & Identity

Flowr renders productivity as editorial. It is designed to feel like a premium, digital-first product magazine:
- **Warm Monochrome Canvas:** Floating card surfaces and panels stand out using translucent overlays instead of heavy borders or strong dropshadows.
- **Serif/Sans Contrast:** Large, elegant display serifs (Crimson Pro) carry headings, editor notes, and assistant messages. In contrast, clean, dense sans-serif layouts (DM Sans) handle utility controls, sidebars, and input labels.
- **Glassmorphism Backdrop:** UI components (drawers, panels, menus) float over the canvas with backdrop-blur effects and subtle highlights.
- **Achromatic Dominance with Gold Accent:** The interface is 95% achromatic, relying on charcoal, warm bone, and gray tones. Color is rationed for semantic actions (e.g. priorities) and a warm accent highlight.

---

## 2. Design Tokens

### A. Color Palette
Flowr uses a CSS-custom-property-driven color system configured for both Light and Dark themes.

| Token | Dark Theme (Primary/Default) | Light Theme | Core UI Role |
| :--- | :--- | :--- | :--- |
| `--app-background` | `#1b1b1a` | `#ebebeb` | Page background |
| `--app-panel` | `#2A2A28` | `#e0e0e2` | Panel sheets, cards, drawers |
| `--app-dark` | `#121212` | `#d3d3d8` | Active element background, active tabs, hover fills |
| `--card-bg` | `#363633` | `#e9e9ec` | Base item card containers (e.g., task cards) |
| `--sys-color` | `#1E1E1D` | `#e1e1e2` | Sidebar background |
| `--foreground` / `--bone-100` | `#eeeee8` | `#242423` | Primary text, titles, bright headers |
| `--dim-foreground` / `--bone-60` | `rgba(233, 233, 226, 0.60)` | `rgba(0, 0, 0, 0.60)` | Secondary text, helper labels, timestamps |
| `--accent` | `#e48921` (Gold-Orange) | `#FA6A2B` (Vibrant Orange) | Highlights, focus states, clock second-hands |
| `--on-accent` | `#242423` | `#FFFFFF` | Text color on top of an accent background |
| `--color-danger` | `#ff6060` | `#ff6060` | Delete actions, overdue alerts, high priority |
| `--brand-blue` | `#2A78D6` | `#2A78D6` | Info text, drag-and-drop blue guides |

#### Translucent "Bone" Overlays
Instead of solid colors, interactive overlays are built using opacity steps of the foreground color.
- **Dark Mode Overlays:** Opacities of `#E9E9E2` (`rgba(233, 233, 226, opacity)`).
- **Light Mode Overlays:** Opacities of `#000000` (`rgba(0, 0, 0, opacity)`).

*Opacity Steps:*
- `var(--bone-2)` / `var(--bone-3)`: `2%` / `3%` — Subtle hover backgrounds and selected cell grids.
- `var(--bone-5)` / `var(--bone-6)`: `5%` / `6%` — Idle tags, small buttons, table row headers.
- `var(--bone-10)` / `var(--bone-12)`: `10%` / `12%` — Hairline borders, active selectors, input fills.
- `var(--bone-15)` / `var(--bone-30)`: `15%` / `30%` — Navigation active row, disabled icons/placeholders.
- `var(--bone-40)` / `var(--bone-70)`: `40%` / `70%` — Completed item text, muted links, secondary text labels.
- `var(--bone-90)` / `var(--bone-100)`: `90%` / `100%` — Semi-bright icons, solid text headlines.

---

### B. Typography

Flowr imports three key typefaces: **Crimson Pro** (Display serif), **DM Sans** (UI sans-serif), and **DM Mono** (Utility monospace).

```css
--font-display: 'Crimson Pro', serif;
--font-sans: 'DM Sans', sans-serif;
--font-mono: 'DM Mono', monospace;
```

#### 1. Display Serif (`font-display` / Crimson Pro)
Used for all major headers, headings, document text blocks, and AI assistant chat responses.
- **Letter Spacing:** Fixed globally at `-0.02em` for headings.
- **Font Weights:**
  - Standard headers/titles: `font-semibold` (`700` in light theme, `600` in dark theme).
  - Editorial body paragraphs: `font-normal` (`400`).
- **Use Cases:** Page titles, widget clocks, document editor text, and bot replies.

#### 2. UI Sans (`font-sans` / `font-ui` / DM Sans)
Used for user-input bubbles, navigation controls, task cards, settings, and tables.
- **Letter Spacing:**
  - **Dark Mode:** `letter-spacing: 0.04em` (gives space for glow and legibility).
  - **Light Mode:** `letter-spacing: -0.01em`.
- **UI Labels (`font-ui-label`):** Uppercase, small text with `letter-spacing: 0.06em` used for section headers (e.g. sidebar categories, uppercase buttons).

#### 3. Monospace (`font-mono` / DM Mono)
Used for clocks, timer digits, code editor blocks, and database data cells.
- **Letter Spacing:** Always forced to `0` (`letter-spacing: 0 !important`).
- **Font Weight:** `500` (Medium).

---

### C. Spacing & Shapes

#### Spacing System
Flowr runs on a **4px base grid**.
- Widget margins, item gaps, and inline padding use increments: `4px` (`gap-1`), `8px` (`gap-2`), `12px` (`gap-3` / dashboard default), and `16px` (`p-4`).
- Section gaps are larger, typically `32px` to `80px` for layout breathing room.

#### Border Radius Scale
Rounded corners are layered from outer blocks to inner controls:
- **Bento Widget Cards:** `rounded-[var(--radius-big)]` (24px)
- **Dialogs / Modals / Outer Panels:** `rounded-[15px]` / `rounded-[16px]`
- **Task Cards / Image Blocks:** `rounded-xl` (12px)
- **Tabs / Mono Pills / Sidebar Rows / Switcher Tracks:** `rounded-[var(--radius-medium)]` (8px)
- **Small Button Fills / Inside Slider Pills / Inputs:** `rounded-[var(--radius-small)]` (6px)
- **Checkboxes / Subtask Selectors:** `rounded-[var(--radius-tiny)]` (4px)
- **Avatars / Floating Badges:** `rounded-full` (9999px)

#### Elevation & Shadows
- **Bento Dashboard Widgets:** Shadowless design. Rely entirely on background contrast and borders.
- **Context Popups / Dropdown Menus:** Glassmorphism overlay shadow `shadow-2xl` with a thin border `border-[var(--bone-12)]` and backdrop blur `backdrop-blur-xl`.
- **Canvas Floating Controls:** Shadow `shadow-[0_4px_12px_rgba(0,0,0,0.12)]`.

---

## 3. Core Interaction Rules

### A. The 0ms Transition Mandate
To feel lightweight and fast, Flowr enforces a **zero-duration transition rule (0ms)** for all standard interactive controls. State changes on hover, focus, active, and selected must occur instantly:
- Navigation row highlights, dropdown items, option lists, and sidebar items **must** use `duration-0` or transition-none. Do not fade background colors.

#### Exceptions:
1. **Dashboard Bento Cards:** Use `transition-all duration-200 ease-in-out` on hover states for fluid layout adjustments.
2. **Structural Expand/Collapse:** Sidebar widths, accordion panels, and nested folder trees use `100ms - 300ms` transitions to preserve spatial continuity.
3. **Canvas Floating Panels:** Hover states inside floating menus (layers, style panel) use `150ms ease-in-out` transitions.

### B. SVG Icon Rendering
High-density layouts cause SVG stroke crowding.
- **Thinner Weights:** Lucide icons are styled with `stroke-width: 1.5px` (1px inside small Mono Pills) to prevent visually heavy lines.
- **Flattened Element Opacities:** Avoid translucent stroke colors like `currentColor` with `var(--bone-30)`. Overlapping SVG lines composite twice and create ugly seam lines.
- **The Correct Way:** Set the SVG color to a solid, fully-opaque shade (like `var(--bone-100)`), and fade the entire element using CSS opacity (`opacity-30` or `opacity-60`). This flattens the vector layers first, then applies transparency.

### C. Popups — scroll fades, not hard cuts
Scrollable popup lists never end in a sharp cut or a divider line. The clipped edge fades (CSS mask, 18px) through `ScrollFade` (`src/components/ui/ScrollFade.tsx`): top fade only when scrolled, bottom fade only when more content is below, nothing when the list fits. No `border-b` under a popup search field and no `popup-divider` / `border-t` between a scrolling list and its footer ("All chats…", Refresh, "Show fewer") — the fade is the separation. Spec: `design/components/scroll_fade.md`. Section headers inside popups are dimmed (`--bone-35`, 11.5px medium; never `--bone-40/45/50` — those tokens are undefined and render full brightness) and a hairline divider (`h-px bg-[var(--bone-6)]`) sits **between** sections only — not above the first, not below the last.

---

## 4. Component Layout & Visual Specifications

### A. Bento Dashboard
Arranged in a grid configuration with `MAX_ROWS = 4` and 6 columns.
- **Grid Gaps:** Default is `12px` (`gap-3` or `GAP = 12`).
- **Widget Styling:**
  - Card borders are rendered via an absolute overlay border: `pointer-events-none absolute inset-0 rounded-[24px] border border-[var(--bone-10)]`. In dark mode, set border opacity to `var(--bone-3)`; in light mode, set it to `var(--bone-6)`.
  - Simple Clock Widget uses `text-7xl font-display font-normal text-foreground tabular-nums tracking-tighter` for digits, and `text-2xl uppercase font-display text-muted-foreground` for the AM/PM indicator.
- **Widget edit/done button:** Uses a **Mono Pill** layout.

### B. Notes Editor (Rich-Text Blocks)
Notes are composed as a single-column block layout.
- **Header Styles:**
  - Title: `text-[28px] font-semibold tracking-[-0.02em] font-display text-bone-100` (Crimson Pro)
  - Heading (H2): `text-[24px] font-semibold tracking-[-0.02em] font-display text-bone-100`
  - Subheading (H3): `text-[20px] font-semibold tracking-[-0.02em] font-display text-bone-100`
  - Body Paragraph: `text-[16px] font-normal font-display leading-[1.6] tracking-[-0.02em] text-bone-100`
- **Quote Blocks:** Styled as `italic text-muted-foreground font-display` with a left border: `border-l-4 border-[var(--bone-10)] pl-4 py-1 mt-3 mb-6 bg-[var(--bone-5)] rounded-r`.
- **Code/Mono blocks:** `font-mono text-[14px] bg-panel border border-[var(--bone-6)] rounded-[16px] px-4 py-3 whitespace-pre overflow-x-auto text-[var(--bone-100)] w-full`.
- **Tables:**
  - Wrapped in `border border-[var(--bone-10)] rounded-[24px] overflow-hidden bg-panel`.
  - Cells are `px-4 py-2.5 text-[13px] font-sans border-b border-r border-[var(--bone-10)] last:border-r-0`.
  - Header Row cells (Row 0): `bg-[var(--bone-5)] font-bold text-[10.5px] uppercase tracking-wider text-bone-100`.

### C. Chat Assistant
- **Title Header:** `text-[26px] font-medium tracking-tight text-foreground font-display`.
- **User Message:** Stays right-aligned, using `bg-[var(--app-dark)] text-[var(--bone-100)] rounded-[12px] px-5 py-3 text-[15px] font-sans (DM Sans)`.
- **Assistant Message:** Left-aligned. Text uses `font-display` (Crimson Pro) with `fontSize: 17px`, `fontWeight: 400`, `leading-[1.6]`.
- **Checklist toggle inside messages:** `w-[16px] h-[16px] rounded-[4px] border flex items-center justify-center cursor-pointer bg-[var(--app-dark)] border-[var(--bone-30)] hover:border-[var(--bone-70)]`.

### D. Kanban Tracker
- **Columns:** flex containers with 12px gaps.
- **Task Card:** `rounded-[12px] border border-[var(--bone-10)] bg-[var(--card-bg)] hover:bg-[var(--app-dark)] p-3 flex flex-col gap-2 transition-colors duration-200 ease-in-out`.
- **Titles & Description:** Title is `text-sm font-medium text-[var(--bone-100)] leading-snug`. Description is `text-[11px] text-[var(--bone-70)] leading-relaxed line-clamp-2`.
- **Priority Tags:** Uses small badges with 15% opacity fills:
  - High: `bg-red-500/15 text-red-400`
  - Medium: `bg-amber-500/15 text-amber-400`
  - Low: `bg-blue-500/15 text-blue-400`

### E. Whiteboard Canvas & Brain Nodes
- **Canvas Canvas Grid:** Grid background pattern drawn using CSS linear-gradients:
  - Grid line width is `1px` composed at `3%` opacity of the text color: `color-mix(in srgb, var(--bone-100) 3%, transparent)`.
  - Dot pattern uses `radial-gradient` circles at `1.2px` diameter.
  - Background sizes scale dynamically with zoom: `backgroundSize: "${20 * scale}px"`.
- **Floating Toolbar:** `bg-panel border border-[var(--bone-12)] shadow-lg rounded-[11px] p-[5px] gap-[4px] canvas-floating-panel`.
- **Brain Node Card:** Fixed card width `width: 200px` with `rounded-xl` (12px) and `border border-[var(--bone-10)]`. Title uses `font-display` `text-base` (16px), preview paragraph uses `text-[11px] text-[var(--bone-70)] line-clamp-4`.

---

## 5. Landing Page Design Blueprint

To build a landing page that matches the app's visual DNA, implement the sections below using the styling rules detailed in this spec.

### Section 1: The Hero Header & Visual Collage
The landing page hero should not use stock photos. Instead, it should utilize an editorial text-and-UI collage that showcases Flowr's visual layout.
- **Main Heading:** Centered display title in **Crimson Pro** serif, size `text-5xl` or `text-6xl`, tracking `-0.02em` in `#eeeee8` text. Emphasize one core feature by wrapping it in *italicized display font* (re-creating Flowr's magazine spread visual style).
- **Subhead:** Small body paragraph at `text-base` in DM Sans with `#eeeee8` at `60%` opacity (`text-[var(--bone-60)]`), explaining Flowr's "second brain" capabilities.
- **Primary/Secondary Pill Pair:** A filled primary CTA button (solid bone color `#eeeee8` background, dark `#1b1b1a` text, fully rounded `rounded-full` capsule) next to a ghost secondary CTA button (transparent background, hairline `#eeeee8` border at `12%` opacity, fully rounded).
- **The Floating UI Collage:** Surround the hero text with floating, cropped UI artifacts from the application, layered with negative margins and subtle glass shadows:
  - **Artifact A (Top-Left):** A snippet of the Kanban Board task card showing subtasks and a priority tag.
  - **Artifact B (Right):** A miniature Clock widget demonstrating the Crimson Pro display time.
  - **Artifact C (Bottom-Center):** A segment of the AI chat window showing a user query bubble and the start of a serif-based bot response.

### Section 2: The Interactive Feature Bento Grid
Directly recreate Flowr's customizable dashboard on the landing page as an interactive feature grid.
- Create a CSS grid matching Flowr's layout (`gap-3` / `12px` gaps).
- **Bento Widget Cards:** Wrap each bento element in `bg-panel` (with absolute overlay borders at `3%` opacity) and `rounded-[24px]` corners.
- **Hover Micro-Animations:** Animate widgets on hover with a standard `transition-all duration-200 ease-in-out` effect. Let them slightly elevate or reveal edit settings.
- **Sample Bento Blocks:**
  - **Block 1 (Double Width):** Interactive Timer Widget (monospace digits, start/pause button, progress ring).
  - **Block 2 (Single Width):** Active Task List (checkbox checklist items with custom borders).
  - **Block 3 (Single Width):** Canvas Style controller panel.

### Section 3: The Document Editor Mockup
Demonstrate note-taking with a clean mockup block showing the visual layout of notes.
- Use `#1b1b1a` canvas background and center the mock page.
- Render headings and body text using **Crimson Pro** with `leading-[1.6]` to create a spacious layout.
- Include a checklist item (`To-do`) with the check box custom classes: `bg-[var(--app-dark)] border-[var(--bone-30)] rounded-[4px]`.
- Include a mock table with header cell formatting: `uppercase bg-[var(--bone-5)] border-[var(--bone-10)] text-[10.5px] font-bold text-bone-100`.

### Section 4: The Chat & AI Assistant simulator
Show the AI assistant's capabilities.
- Right-aligned User Bubble: `#121212` background, `rounded-[12px]`, text in DM Sans.
- Left-aligned Assistant Bubble: Text in Crimson Pro (`leading-[1.6] font-normal text-bone-100`).
- Embed a formatted code snippet card: `bg-panel border border-[var(--bone-6)] rounded-[16px]` with monospace code text inside.

---

## 6. Landing Page Code Snippets

Use the CSS and Tailwind structures below to construct your landing page elements.

### A. Tailwind CSS v4 Theme Mapping
Add these configuration settings to your Tailwind layout to match the app's tokens:

```css
@theme {
  /* Theme Colors */
  --color-background: #1b1b1a; /* Dark-first canvas background */
  --color-panel: #2A2A28;      /* Panel container fill */
  --color-dark: #121212;       /* Active tab/dark hover fill */
  --color-card-bg: #363633;    /* Item card container fill */
  --color-sidebar: #1E1E1D;    /* Sidebar sheets */
  --color-accent: #e48921;     /* Primary Gold-Orange highlight */
  
  /* Bone Opacities */
  --color-bone-2: rgba(233, 233, 226, 0.02);
  --color-bone-5: rgba(233, 233, 226, 0.05);
  --color-bone-6: rgba(233, 233, 226, 0.06);
  --color-bone-10: rgba(233, 233, 226, 0.10);
  --color-bone-12: rgba(233, 233, 226, 0.12);
  --color-bone-30: rgba(233, 233, 226, 0.30);
  --color-bone-60: rgba(233, 233, 226, 0.60);
  --color-bone-70: rgba(233, 233, 226, 0.70);
  --color-bone-100: #eeeee8;

  /* Fonts */
  --font-display: 'Crimson Pro', serif;
  --font-sans: 'DM Sans', sans-serif;
  --font-mono: 'DM Mono', monospace;

  /* Border Radii */
  --radius-big: 24px;
  --radius-xl: 12px;
  --radius-medium: 8px;
  --radius-small: 6px;
  --radius-tiny: 4px;
}
```

### B. Bento Widget Card Template (HTML/Tailwind)
Copy this structure to create beautiful bento blocks on your landing page:

```html
<!-- Bento Widget Card -->
<div class="h-full relative group transition-all duration-200 ease-in-out hover:scale-[1.01] rounded-big overflow-hidden bg-panel p-5 flex flex-col justify-between">
  <!-- Hairline Border Overlay -->
  <div class="pointer-events-none absolute inset-0 rounded-big border border-bone-10 opacity-30"></div>
  
  <!-- Widget Content -->
  <div>
    <h4 class="text-[15px] font-semibold text-bone-100 tracking-tight font-sans mb-2">Timer Widget</h4>
    <p class="text-[11px] text-bone-60 font-sans tracking-wide leading-normal">Interactive time tracking for workspaces.</p>
  </div>
  
  <!-- Monospace Digits display -->
  <div class="mt-4 text-4xl font-mono font-medium text-bone-100 tracking-normal">
    00:25:00
  </div>
</div>
```

### C. Chat Bubble Template (HTML/Tailwind)
Copy this structure to build the AI simulator bubbles:

```html
<!-- Simulator Chat Area -->
<div class="w-full flex flex-col gap-4 font-sans p-6 rounded-xl bg-sidebar/50">
  
  <!-- User Query -->
  <div class="flex flex-col items-end gap-1 ml-auto max-w-[85%]">
    <div class="px-5 py-3 rounded-[12px] bg-dark text-bone-100 text-[15px] leading-snug font-sans">
      How are note-taking and whiteboard canvas linked in Flowr?
    </div>
    <span class="text-[10px] text-bone-30 mr-1">You</span>
  </div>

  <!-- Bot Response -->
  <div class="flex items-start gap-3 w-full">
    <!-- Avatar -->
    <div class="w-8 h-8 rounded-full bg-bone-12 flex items-center justify-center text-bone-100 font-bold text-xs select-none">
      AI
    </div>
    <!-- Prose Bubble -->
    <div class="flex-1 text-[17px] font-normal font-display leading-relaxed text-bone-100">
      Every note block can be dropped directly onto the <span class="italic text-accent font-medium">infinite canvas</span>. Moving blocks around preserves their editable state and links them automatically in your brain map.
    </div>
  </div>
</div>
```

### D. Theme Transition Effect (Skiper UI / View Transitions API)
Flowr utilizes the browser **View Transitions API** combined with custom CSS radial/clip-path animations (from `skiper26.tsx` / `@/lib/themeTransition.ts`) when switching between light and dark themes.

- **Animation Variants:** `circle` (radial expansion), `rectangle` (polygon wipe), `circle-blur` (soft-edge radial blur reveal), and `polygon`.
- **Easing Function:** Custom cubic-bezier easing curves:
  - `--expo-out`: `cubic-bezier(0.16, 1, 0.3, 1)`
  - `--expo-in`: `cubic-bezier(0.7, 0, 0.84, 0)`
- **Implementation in Code:** `useTheme().setTheme('dark', { variant: 'circle-blur', start: 'bottom-left', blur: true })`
- **Default Animation:** Soft blurred circle expanding outward from the bottom-left corner (`variant: 'circle-blur'`, `start: 'bottom-left'`).
- **Fallback Behavior:** Browsers without View Transition API support immediately switch root CSS classes (`.dark` / `.light`) without animation.
