---
name: design-foundations
description: Use when making any visual decision — layout, type, color, spacing, components — or auditing a visual deliverable; holds the 100 golden rules and the red-flag list
bundle: design
source: bundled
version: 8
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design Foundations — 100 Golden Rules + Red Flags

Use this skill for **every** visual deliverable (page, dashboard, document/PDF, slide, poster, social image, diagram, mockup) before choosing a single color or font, and again during `design-audit`. These rules are the floor a senior designer expects. They are not suggestions — a deliverable that breaks them is not finished.

## When to Use

- Before designing anything visual (pair with `design-workflow` and the medium skill).
- When extracting or authoring a design system (`design-system-builder`).
- When auditing/critiquing an output (`design-audit`) — walk the red-flag list as a checklist and fix every hit.
- Not for pure text answers, code-only tasks or data extraction with no visual output.

## The Iron Law

**Every visual choice must be a named decision: a role in the design system's `tokens.json` or a numbered rule below. No raw hex, no arbitrary font size, no "default" styling that nobody chose.** If you cannot say why a value is there, remove it or map it to a token.

## Golden rules (follow all 100)

### A. Hierarchy & focus
1. One primary focal point per view; everything else supports it. The document opens with its title (H1) — no decorative kicker, eyebrow or meta row above it.
2. Rank content in at most three tiers (primary, secondary, tertiary) and make the eye land in that order.
3. Create hierarchy with size, weight, color or space — change at most two of them for the same jump.
4. Lead with the outcome/headline, follow with proof/details; never bury the message in body copy.
5. Pass the 3-second squint test: if everything blurs to equal gray, the hierarchy is missing.
6. On a stats/metrics view, the most important number is the largest element.
7. Use one accent moment per viewport, not ten.
8. Secondary and destructive actions are visually quieter than the primary action.
9. Two competing focal points = no focal point: split the view or demote one.
10. Never center-align body copy; center only short display statements.

### B. Layout, grid, alignment, proximity
11. Every element aligns to a column, a baseline, or the edge of another element — no stray gaps.
12. One grid per deliverable; take margins and gutters from it instead of eyeballing.
13. Group by proximity first and boxes second; whitespace beats borders.
14. Left-align text blocks to one edge; keep the ragged side consistent.
15. Outer page margin ≥ inner gutters; content never touches the container edge (except deliberate full-bleed media).
16. Repeat spacings from the scale only (4 · 8 · 12 · 16 · 24 · 32 · 48 · 64) — no 13px/17px/21px one-offs.
17. Section spacing > block spacing > item spacing: the space hierarchy mirrors the content hierarchy.
18. Keep one dominant alignment axis per layout.
19. Tables: left-align text, right-align numbers, header rule only, no vertical lines.
20. Dense data needs wide containers — never cram a five-column table into 320px; let it scroll instead.
21. Follow natural reading order (top-left → bottom-right); use F/Z scanning for dense content.
22. Break the grid deliberately at most once (full-bleed image, oversized numeral) — one accent, not chaos.

### C. Whitespace & rhythm
23. Whitespace is an active element: reserve it first, then fill.
24. Zero breathing room anywhere is a defect; every section needs a calm edge.
25. Vary density on purpose: a tight block reads louder beside a spacious one; don't make everything equally dense.
26. Same relationship → same gap everywhere; spacing rhythm is a contract.
27. Don't fill an empty area just because it's empty; empty space is a decision.
28. Margins > gutters > item gaps.
29. Space between sections ≥ 2× the largest gap inside a section.
30. Anchor layouts to the top and left of the safe area — avoid floating center stacks.

### D. Typography
31. Design for legibility first: body 15–17px (print 10–11pt), line-height 1.45–1.58 (1.5 default — tighter reads better and saves vertical room); display 1.05–1.2.
32. Reading measure 60–75 characters per line; split columns or widen margins instead of long lines.
33. Two typefaces maximum (display + body); monospace only for code and data.
34. One type scale per deliverable; jump in pairs (12 · 14 · 16 · 20 · 26 · 34 · 46 · 64); no arbitrary sizes.
35. Weights 400 (body) / 500 (headings, labels) / 600 (strong, emphasis) only — light paper uses the same weights as dark, never heavier; bold serif headings look chunky, so keep serif headings at 500.
36. No all-caps for long text; small caps only for short labels.
37. Tune tracking: display titles tighter (−0.01em), small caps looser (+0.06–0.10em) — never leave defaults blindly.
38. Left-align; justify only for print columns and turn hyphenation off.
39. Tabular figures in tables and metrics; proportional figures in prose.
40. Avoid widows, orphans and stranded single words in titles and headings.
41. Use paragraph spacing or first-line indents — not both.
42. Emphasis with bold or italics for titles/quotes; never underline for emphasis; links need a non-color cue.
43. Every piece of text must be readable at 100% zoom; minimum 11px for meta labels, 12px for UI text.

### E. Color & contrast
44. Never pure `#FFFFFF` on pure `#000000`; use the off-paper / off-ink ramp.
45. 60/30/10 split: neutral ground ≈60%, secondary surfaces ≈30%, accent ≤10%.
46. Colors by role, not taste: ground, surface, ink, muted, rule, accent, status.
47. One dominant accent hue; a second hue earns its place only as a semantic status color.
48. Ban purple→blue hero gradients; any gradient must be role-named in tokens and justified.
49. Accent is for emphasis and action only — never decoration.
50. Body text contrast ≥ 4.5:1, large text ≥ 3:1; check the muted ramp too.
51. Status colors are semantic and colorblind-safe: pair every status color with an icon or label.
52. At most three surface steps (ground, card, elevated); no rainbow of grays.
53. Borders are low-contrast hairlines one step above the surface; never bright white strokes on dark.
54. Dark mode is not an inversion: lift surfaces with warmth and lower the accent chroma.

### F. Surfaces, borders, radius, elevation
55. **Concentric nesting**: inner radius = outer radius − padding between them; a child radius never exceeds its parent's.
56. One radius family per UI (e.g. 5 / 8 / 12 / 16 / 24) paired with element size; `rounded-full` only for dots, pills and avatars.
57. Avoid card-in-card; when nesting is unavoidable, the inner box drops its border and uses one tint step.
58. Borders exist for grouping or focus; if whitespace can group it, drop the border.
59. Elevation is one subtle shadow step — no stacked glows, no multi-shadow light shows.
60. No glassmorphism or backdrop-blur by default; only when a design system role names it and the medium needs it.
61. Popups and menus over light pages use an opaque panel color — never near-white translucency.
62. One border width (1px) everywhere; focus ring 1–2px accent with an offset.
63. Empty states are designed, not defaults: a sentence explaining the empty state plus one affordance.
64. Separators are either a hairline or space — not both; no double borders (card border plus list lines). **A rule separates sections, never a heading from its own text**: no `hr` directly under a heading, no heading `border-bottom`, no rule under every heading, and never two full-width rules stacked within 24px.
65. Mixing radii families on sibling controls (4 next to 16) is forbidden; optical alignment first.
66. Every card uses one padding family; media inside a card follows rule 55.
67. Shadows imply height: don't put a shadow on an element that does not float (inline chips, table rows).

### G. Components, states, interaction
68. Every interactive element defines hover, focus, active, disabled and loading states.
69. At most three button weights (primary, secondary, ghost); one primary button per view.
70. Hover changes paint only (background, border, opacity) — never layout or size.
71. Touch targets ≥ 40px; a clickable row makes the entire row clickable.
72. Forms: label above the field, one column, inline validation at the field, error text attached to the field.
73. Disabled controls explain why (hint or tooltip) — never just gray out silently.
74. Icons come from one set with one stroke width at 16/18/20px; never emoji as icons.
75. Icons pair with labels except for universal glyphs (search, close, copy).
76. Skeleton or spinner only for operations >300ms; reserve layout space while loading (no jump).
77. Destructive actions use the danger tone and need confirmation.

### H. Motion
78. Motion explains change (where something came from); 140–220ms, ease-out.
79. Animate only transform and opacity; never `transition: all`; no bounce or elastic easing.
80. Respect `prefers-reduced-motion`.
81. One motion idea per view; repeated shimmer/pulse only for genuine loading or live status.
82. No entrance animation on critical content — content is visible on the first frame or fades in fast.

### I. Content, imagery, data
83. Copy is design: short labels, plain verbs, no filler ("Elevate your workflow", "Seamless experience").
84. No emoji as icons; emoji belong in conversation, not in UI chrome.
85. Imagery is real, consistent and owned: one photography or one illustration style — never mixed styles or generic blobs.
86. Charts: no 3D, no rainbow pies; colorblind-safe palette, direct labels, clear axes and units.
87. One chart idea per card; remove gridline clutter; no dual y-axis unless unavoidable.
88. Tables and charts show units in the header, align numbers, and label deltas with direction words.
89. No placeholder (Lorem ipsum / "Text here") in final output — and no raw LaTeX/TeX source anywhere (including inside `.math`/`code` spans): no `$...$`, `\frac`, `\cdot`, `\in`, `\mathbb`, raw `^` — formulas are typeset as HTML/CSS or a math renderer.
90. Facts, numbers and quotes come from the actual content; never invent statistics or testimonials.
91. Social images and posters deliver one message at a 3-second read and stay legible at thumbnail size.
92. Slides: one idea per slide, ≤6 lines, big type; detail lives in speaker notes.

### J. Process
93. Commit to a brief before layout: audience, medium, three tone adjectives, one deliberate bold move.
94. Pick a design system and design from its tokens; any raw value must exist in `tokens.json` (rule 94).
95. Reference-first: mirror the structure of one real reference; never blend three references into mush.
96. Wireframe in grayscale first, color last.
97. Audit against these rules and the red-flag list, fix, re-audit, then deliver (`design-audit`).
98. Never let a default font, color or radius slip in unexamined.
99. Check at real output size (print pt/mm, 3:4 social, 16:9 slide, phone and desktop widths).
100. If the result could belong to any generic AI product, redesign the focal area until it couldn't.

## Red flags (reject or fix before shipping)

### Hierarchy & focus
- No clear focal point — everything competes at the same weight.
- Two or more primary buttons in one view.
- Body copy centered; long centered paragraphs.
- Headline buried below the fold or under a larger illustration.
- Icons brighter than the titles they explain.
- A grid of identical cards with no "lead" card.

### Layout & whitespace
- Edges misaligned by a few pixels; mixed alignments (left + center + right) in one section.
- Equal gaps everywhere — grouping is not visible.
- Content touching container edges; cramped page margins.
- Arbitrary spacing values (13px, 17px, 21px) that match nothing.
- Zero breathing room; overfilled screen; text running under floating elements.
- Default "centered card on gradient" composition.
- Elements floating in mid-air (not aligned to anything) just to fill space.
- Card padding unequal on sibling cards (one 12px, one 20px).
- Page sections with no clear break — three topics blurred into one block.

### Typography
- Walls of text; lines over 75 characters; tiny 11px body text.
- Three or more typefaces, or Inter/system sans with no intent behind it.
- All-caps paragraphs; underlined text used as emphasis.
- Headings off the type scale; 3+ heading sizes in one section.
- Widows/orphans and single words stranded on their own line.
- Default browser link blue / default margins left untouched.
- A horizontal rule directly under a heading (dividing the heading from its own paragraph), a border-bottom on headings, or a line under every heading — rules separate sections only.
- A decorative kicker/eyebrow/meta row above the main title; the title repeated in both running header and footer; byline duplicated in the title block.
- Running header carrying filler labels ("A 3-PAGE GUIDE", "PERSONAL FINANCE · STUDENT EDITION") instead of useful part/section info — omit the header instead.
- Body weight above 400 or bold serif headings (600/700 Crimson Text) — emphasis 600 max, headings are 400 by default.
- Web fonts silently missing (Times/Arial/Segoe rendered instead of the design system faces).
- Footer using position:absolute, clipped, or missing from later pages; blank trailing page.
- Table numeric header left-aligned while the data is right-aligned; cool blue-grey header fill on warm paper; cells clipped.
- Accent used on every box/heading number (more than one accent moment per page); blue used for non-interactive marks like static checkboxes.
- Bold used everywhere so nothing is bold.
- Justified text with rivers of whitespace (screen); hyphenated words bleeding into body copy.
- Inline code blocks wrapping mid-token or overflowing their column.
- Heading hierarchy jumping levels (h1 → h3, skipping a size step).
- Letter-spacing left default on display sizes and small caps alike.
- Text over busy imagery with no scrim/plate — unreadable contrast.

### Color
- Pure white on pure black, or bright white strokes on dark surfaces.
- Purple→blue gradient hero; rainbow accents; glow effects.
- Accent used as decoration; more than one accent hue per view.
- Low-contrast muted text (fails 4.5:1) and color-only status encoding.
- Dark mode produced by literal inversion (harsh contrast, glowing accents).
- More than three surface steps (five grays competing for no role).
- Semantic color (red/green) without icon or label support.
- A "brand color" picked from CSS defaults instead of the system role.
- Shadow color pure black at high opacity (muddy halo on dark surfaces).

### Surfaces & components
- Card-in-card-in-card nesting; every card rounded-2xl.
- Child radius larger than parent radius (non-concentric corners).
- Glassmorphism everywhere; heavy multi-layer drop shadows.
- Border + shadow + fill on the same element with no role for each.
- Mixed radius families on sibling controls.
- Missing hover/focus/disabled states; inconsistent button heights.
- Emoji as icons; mixed icon sets; unlabeled icon-only mystery buttons.
- Disabled control with no explanation; no loading state on async actions.
- Border and whitespace both grouping the same items (double grouping).
- Two list separators (card border + row divider) stacking into a double line.
- Shadows on non-floating elements (chips, inline badges, table rows).
- Copy-pasted component sizes that differ by 2–4px across sections.
- A "secondary" button styled as loud as the primary one.
- Wrong empty state ("no data" raw text with no sentence or affordance).

### Motion
- `transition: all`; bounce/elastic easing; 500ms+ UI transitions.
- Shimmer on content that is not loading; spinner for instant actions.
- Entrance animation that hides critical content on first paint.
- Hover motion that shifts layout (element jumps size or position).
- Multiple unrelated animations competing on one screen.

### Content & data
- Filler copy: "Elevate your workflow", "Seamless experience", "Innovative solutions".
- Lorem ipsum, "Text here", invented statistics or testimonials.
- Generic blob/stock illustrations; mixed illustration styles.
- 3D or rainbow pies; 8-slice pies; unlabeled axes; legend-only charts; dual y-axes.
- Numbers without units; deltas without direction words.
- Three identical feature cards with icon + one-line blurb as the whole page.
- Stock "abstract purple sphere / wave" hero art.
- Claim headline with no specific noun, number or promise.
- Slides/posters cramming paragraphs where one sentence belongs.
- Inconsistent units (one KPI in %, the next in absolute with no unit).

### Process
- No brief, no design system, no tokens.
- First draft shipped as final; no audit pass.
- Not checked at real output size.
- Lookalike of a default template ("hero + three feature cards").
- Values "close enough" to tokens (14.5px, #FAFAFA against a #F7F2EA ground).
- No check at mobile/thumbnail/print scale before saying it is done.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "The default font/color is fine here." | A default nobody chose is a failure of rule 98. Pick from the system or write a token. |
| "It looks clean and minimal." | Empty and clean are different. Check rule 5 (squint test) and rule 29 (section rhythm). |
| "A small kicker row above the title looks editorial." | It's clutter and fails the header rules — title + optional deck only. |
| "Light mode needs bolder type to read." | No — light mode uses the same weights as dark (400/500/600), bold serif reads chunky. |
| "Gradients/glass look modern." | They are ban-list items unless the design system names them (rules 48, 60). |
| "More colors make it lively." | Roles first (rule 46); one accent per view (rule 47). |
| "The table just needs to fit." | Rule 20: scroll or widen; never crush columns or wrap code mid-token. |
| "Accessibility is extra." | Contrast and legibility are rules 50/31 — not optional polish. |
| "I'll audit at the end." | Audit is a loop: build → red-flag pass → fix → re-audit before delivering. |

## Process (run in order)

1. Write the brief (audience, medium, 3 tone adjectives, one bold move, reference) and pick the design system (`list_design_systems` / `read_design_system`).
2. Plan the hierarchy: list the 3 tiers and the single focal point before any layout.
3. Choose the layout skeleton and type scale from the tokens; wireframe grayscale.
4. Build with token values only; log every raw value you add and either map it to a token or remove it.
5. Apply color last from roles; check contrast ≥ 4.5:1.
6. Walk the red-flag list top to bottom; fix every hit.
7. Check at real output size (rule 99), re-audit, then open the result in the pane and report what you verified.
