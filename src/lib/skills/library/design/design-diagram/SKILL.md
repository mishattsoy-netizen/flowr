---
name: design-diagram
description: Use when building diagrams, flowcharts, architecture maps, mind maps or process visuals as clean SVG/HTML — orthogonal routing, labels, legend, consistent stroke, hierarchy
bundle: design
source: bundled
version: 6
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design Diagram — Structure You Can Read

A diagram is an argument about relationships. Clarity beats ornament: orthogonal lines, consistent strokes, labels on nodes, one legend, hierarchy by grouping. Pair with `design-foundations`. Build as inline SVG inside one self-contained HTML (viewBox, tokens as CSS vars) so it scales and exports.

## When to Use

- Flowcharts, architecture/cloud diagrams, sequence/process visuals, org/pipeline maps, mind maps, decision trees.
- Diagrams embedded in a page or document (HTML/SVG) or delivered standalone.
- Not for charts encoding numbers (`design-dashboard`) or decorative illustrations.

## The Iron Law

**Read it in 5 seconds: where it starts, where it flows, where it ends — without a hover or a caption.** If arrows cross nodes or labels float unowned, redraw.

## Rules

1. Grid: lay nodes on an 8px grid with tokens' spacing; every node same size family unless hierarchy demands a larger primary node.
2. Routing: orthogonal (right-angle) connectors, rounded corner elbows, minimum bends; arrows avoid crossing nodes and each other where possible.
3. One stroke family: node border 1–1.5px, connectors 1.5–2px, consistent dash meaning (dashed = async/secondary, defined in legend).
4. Nodes: one fill (surface) + ink label; max 2 lines per node; accent only for the primary/hot path.
5. Labels belong to edges or nodes — never floating; edge labels sit on a background chip that breaks the line.
6. Direction: top→bottom or left→right, never mixed; reading order matches numbering.
7. Grouping: containers with a thin rule/tint and a small caps title; max 2 nesting levels.
8. Legend once (bottom-left or top-right) when shape/line/color variants exist; colors colorblind-safe and semantic.
9. Type: node labels 12–14px, container titles 11–12px small caps muted, captions 11px; measure short.
10. Export: SVG viewBox scales cleanly; test at 50% zoom and in grayscale.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "Curved lines look nicer." | Curves hide direction; orthogonal routing is the rule. |
| "I'll label the colors in the caption." | A legend on the diagram — captions don't survive screenshots. |
| "All nodes can be small except the hot one." | Hierarchy is one accent; consistent node sizing elsewhere. |
| "More detail per node is helpful." | Max 2 lines; push detail to a caption or table. |

## Red flags

- Edge crossings, arrows ending in empty space, labels floating unowned.
- Mixed curve + orthogonal lines; 3+ stroke widths; dashed lines with no meaning.
- Mixed directions; no clear start/end; containers nested 3+ levels.
- Rainbow node fills; accent used on many nodes; 8px text.
- Diagram unreadable at 50% or in grayscale.

## Process

1. Read system + foundations; list the nodes and edges (this is the graph, not a picture yet).
2. Choose direction and grouping; pick primary/hot path (accent).
3. Compute a grid layout on paper-first coordinates; size the viewBox around it.
4. Write SVG with tokens as CSS vars; orthogonal connectors, label chips, legend.
5. Render in pane; inspect at 100%, 50%, and 1:1 print scale.
6. Audit red flags; fix; deliver SVG/HTML.
