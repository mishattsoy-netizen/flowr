# Print CSS for PDF documents

Reference for `document-pdf`: the skeleton of `assets/documents/<slug>/document.html` and the print rules that reliably survive a headless Chromium conversion (Edge, Chrome, chromium).

## Skeleton

One file, inline CSS, no scripts. Replace the tokens with the design system's values, or with the fallback palette (off-white paper, near-black text, one accent).

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Q3 Sales Report</title>
<style>
  @page { size: A4; margin: 20mm 18mm;
          @bottom-right { content: counter(page) " / " counter(pages); } }
  :root { --paper: #f5f3ee; --ink: #1c1c1a; --accent: #9a3b1f; --rule: #d8d3c8; }
  html { background: var(--paper); color: var(--ink); print-color-adjust: exact;
         font: 11pt/1.5 Georgia, "Times New Roman", serif; }
  body { margin: 0; }
  h1, h2, h3 { font-family: "Segoe UI", Arial, sans-serif; line-height: 1.2; break-after: avoid; }
  h2 { color: var(--accent); }
  p { orphans: 2; widows: 2; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border-bottom: 1px solid var(--rule); padding: 6pt 8pt; text-align: left; }
  thead { display: table-header-group; }
  tr, figure { break-inside: avoid; }
  figure { margin: 1em 0; }
  img { max-width: 100%; height: auto; }
  @media print { a { color: inherit; text-decoration: none; } }
</style>
</head>
<body>
<main>
  <h1>Q3 Sales Report</h1>
  <p class="summary">One short paragraph: what the document is and what the reader should take from it.</p>
  <section><h2>1. First section</h2><p>…</p></section>
</main>
</body>
</html>
```

## Rules worth knowing

- `@page { size: A4; margin: 0 }` for full-bleed designs: the `@page` margin is the white border the browser leaves, so page margin shows as a solid white frame around any tinted block. Paint the ground on `html, body` (`print-color-adjust: exact`) and pad inside each `.sheet` (`width: 210mm; min-height: 297mm; padding: 18mm; box-sizing: border-box; background: var(--paper); break-after: page`). Keep `@page { margin: 18mm }` only for plain white-paper documents with no page fill — then the margin reads as normal paper, not a white padding frame.
- Page numbers live in `@page` margin boxes (`@bottom-right`, `@bottom-center`, `@top-left`). Current Chrome and Edge render them; older engines ignore them. Verify in the first PDF and drop the rule if the footer is absent — never add scripts for it.
- `print-color-adjust: exact` makes background colours print. Without it the paper colour, table stripes and accent bars are silently dropped.
- `break-inside: avoid` on `tr`, `figure`, and any block that must stay whole; `break-after: avoid` on `h1`–`h3` so a heading never sits alone at the bottom of a page; `break-before: page` on a section that must start a new sheet.
- `thead { display: table-header-group; }` repeats the header row when a long table crosses pages. On very long tables drop `break-inside: avoid` from the table itself; keep it on rows.
- `orphans` and `widows` at 2 stop single lines stranded at a page edge.
- Fonts: local system stacks only. A remote font link fails offline and changes line lengths between the browser and the PDF. Body 10.5–11.5pt with line-height 1.45–1.55 reads well in print; headings in a second family, in the ink or accent colour.
- Images: files in the same folder as `document.html` (copy with `copy_asset`), referenced by relative path. No `https://` images, no `<svg>` with external references.
- Never include `<script>`, `@import url(https://…)`, analytics pixels or form elements. The file must render from disk with the network off.

## Page furniture

- Page numbers: from the `@page` margin box; drop the `--no-pdf-header-footer` flag only if a rule inside the document covers the same ground, since the browser footer also prints the URL and date.
- Footers and running heads belong in CSS, not in the text.
- A cover page is its own `<section class="cover">` with `break-after: page`; keep the title block simple, no full-bleed colour.

## Checking the result

1. Convert, then list the folder: the PDF exists and its size is above zero.
2. `pdfinfo document.pdf` prints `Pages:`; read the number, do not estimate it.
3. Read the HTML back with `read_content` when the PDF looks wrong — blank output usually means the text never landed inside `<body>`, a print media rule hides it, or the margins are larger than the paper.
