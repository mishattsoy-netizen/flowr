import { EditorBlock } from '@/data/store.types';
import { resolveMediaSrc } from '@/lib/note-editor/mediaSrc';
import katex from 'katex';

// Renders the block tree to plain, semantic, read-only HTML for PDF export.
// Deliberately does not reuse BlockRenderer: that component renders interactive editor
// chrome (drag handles, hover controls, contentEditable, nested flex wrappers) which
// confuses paged.js's layout/fragmentation math and can't fragment mid-block. block.content
// is already inline HTML (see inlineToHtml in markdownBlocks.ts), so it's used directly.

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const LIST_TYPES = new Set<string>(['bulletList', 'dashedList', 'numberedList', 'checklist']);

function isListType(type: string): boolean {
  return LIST_TYPES.has(type);
}

/** Inline alignment for a block; 'left' is the default so it needs no style. */
function textAlignAttr(align?: string | null): string {
  if (!align || align === 'left') return '';
  return ` style="text-align:${align}"`;
}

/** Editor media sizing: 1..4 → 25%..100%, unset → half width (see NodeViews mediaWidthPercent). */
function mediaWidthPercent(width?: number): string {
  if (!width || !Number.isFinite(width)) return '50%';
  if (width >= 4) return '100%';
  return `${Math.round((width / 4) * 100)}%`;
}

function figureAlignItems(align?: string | null): string {
  if (align === 'center') return 'center';
  if (align === 'right') return 'flex-end';
  return 'flex-start';
}

function renderTable(block: EditorBlock): string {
  const data = block.tableData ?? [];
  if (data.length === 0) return '';
  const [header, ...rows] = data;
  const cols = Math.max(header.length, ...rows.map(r => r.length), 1);
  const pad = (row: string[]) => {
    const out = row.slice(0, cols);
    while (out.length < cols) out.push('');
    return out;
  };
  const colAlign = block.tableAlign ?? [];
  const cellAttr = (col: number) => {
    const align = colAlign[col] ?? block.align;
    return textAlignAttr(align);
  };
  const theadHtml = `<thead><tr>${pad(header).map((c, i) => `<th${cellAttr(i)}>${c}</th>`).join('')}</tr></thead>`;
  const tbodyHtml = rows.length
    ? `<tbody>${rows.map(row => `<tr>${pad(row).map((c, i) => `<td${cellAttr(i)}>${c}</td>`).join('')}</tr>`).join('')}</tbody>`
    : '';
  const cls = [
    'pdf-export-table',
    block.tableBorder === 'horizontal' ? 'pdf-export-table-border-horizontal' : '',
    block.tableBorder === 'none' ? 'pdf-export-table-border-none' : '',
  ].filter(Boolean).join(' ');
  // The table-level alignment is also mirrored onto the table itself so a GFM table
  // with a `<!-- flowr:align=... -->` marker carries it even before cell CSS applies.
  const tableAttr = block.align && block.align !== 'left' ? ` style="text-align:${block.align}"` : '';
  return `<table class="${cls}"${tableAttr}>${theadHtml}${tbodyHtml}</table>`;
}

function renderListItems(blocks: EditorBlock[], type: 'bulletList' | 'numberedList' | 'dashedList' | 'checklist'): string {
  const tag = type === 'numberedList' ? 'ol' : 'ul';
  const cls = type === 'dashedList' ? ' class="pdf-export-dashed"' : '';

  // Children of an item can be nested list items (one block per item at the next depth,
  // grouped here so consecutive siblings share one <ul>/<ol>) or ordinary continuation
  // blocks (e.g. a second paragraph). Legacy block trees store both in `children`.
  const renderItemChildren = (b: EditorBlock): string => {
    const kids = b.children ?? [];
    let html = '';
    let i = 0;
    while (i < kids.length) {
      const child = kids[i];
      if (isListType(child.type)) {
        const kind = child.type as 'bulletList' | 'numberedList' | 'dashedList' | 'checklist';
        const group: EditorBlock[] = [];
        while (i < kids.length && kids[i].type === kind) {
          group.push(kids[i]);
          i++;
        }
        html += renderListItems(group, kind);
      } else {
        html += renderBlock(child, kids, i);
        i++;
      }
    }
    return html;
  };

  const renderItem = (b: EditorBlock): string => {
    const inner = renderItemChildren(b);
    if (type === 'checklist') {
      // The nested list must sit in the content column (not directly in the flex li,
      // where it would land beside the text instead of below it).
      return `<li class="pdf-export-checklist-item${b.checked ? ' checked' : ''}"><span class="pdf-export-checkbox" aria-hidden="true"></span><div>${b.content}${inner}</div></li>`;
    }
    return `<li>${b.content}${inner}</li>`;
  };

  return `<${tag}${cls}>${blocks.map(renderItem).join('')}</${tag}>`;
}

function renderChildren(block: EditorBlock): string {
  if (!block.children || block.children.length === 0) return '';
  return renderBlocks(block.children);
}

function renderFigure(block: EditorBlock, src: string, isVideo: boolean, caption?: string): string {
  const resolved = resolveMediaSrc(src);
  const width = mediaWidthPercent(block.mediaWidth);
  const align = figureAlignItems(block.align);
  const media = isVideo
    ? `<video src="${escapeHtml(resolved)}" controls style="width:${width}"></video>`
    : `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(caption ?? '')}" style="width:${width}" />`;
  const captionHtml = caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : '';
  return `<figure class="pdf-export-figure" style="align-items:${align}">${media}${captionHtml}</figure>`;
}

function renderBlock(block: EditorBlock, siblings: EditorBlock[], index: number): string {
  switch (block.type) {
    case 'text': {
      const tag = block.style === 'title' ? 'h1'
        : block.style === 'heading' ? 'h2'
        : block.style === 'subheading' ? 'h3'
        : block.style === 'mono' ? 'pre'
        : 'p';
      if (tag === 'pre') {
        // Code block content is plain text (not inline HTML) — escape it so code that
        // contains `<tag>` or `&` renders literally instead of being parsed as markup.
        return `<pre class="pdf-export-code"><code>${escapeHtml(block.content ?? '')}</code></pre>`;
      }
      return `<${tag}${textAlignAttr(block.align)}>${block.content}</${tag}>${renderChildren(block)}`;
    }
    case 'quote':
      return `<blockquote${textAlignAttr(block.align)}>${block.content}${renderChildren(block)}</blockquote>`;
    case 'divider':
      return `<hr />`;
    case 'table':
      return renderTable(block);
    case 'bulletList':
    case 'dashedList':
    case 'numberedList':
    case 'checklist': {
      // Group consecutive siblings of the same list type into one <ul>/<ol>.
      const prevSibling = siblings[index - 1];
      if (prevSibling && prevSibling.type === block.type) return '';
      const group: EditorBlock[] = [block];
      for (let i = index + 1; i < siblings.length && siblings[i].type === block.type; i++) {
        group.push(siblings[i]);
      }
      return renderListItems(group, block.type);
    }
    case 'image':
    case 'video': {
      if (block.mediaItems && block.mediaItems.length > 1) {
        // Multi-cell grid export
        const cells = block.mediaItems.filter(it => it.mediaUrl).map(it =>
          renderFigure(block, it.mediaUrl!, it.mediaType === 'video', it.mediaCaption)
        ).join('');
        return `<div class="pdf-export-media-grid">${cells}</div>`;
      }
      // Single-cell export
      if (!block.mediaUrl) return '';
      const isVideo = block.mediaType === 'video' || block.type === 'video';
      return renderFigure(block, block.mediaUrl, isVideo, block.mediaCaption);
    }
    case 'link':
      return `<p${textAlignAttr(block.align)}>${block.content}</p>`;
    default:
      return block.content ? `<p${textAlignAttr(block.align)}>${block.content}</p>` : '';
  }
}

function renderBlocks(blocks: EditorBlock[]): string {
  return blocks.map((b, i) => renderBlock(b, blocks, i)).join('');
}

// Math arrives from legacy.ts as a placeholder span carrying the raw TeX in
// data-latex (see mathSpan there). The PDF is the one export that typesets it, so
// swap each placeholder for real KaTeX markup here - the same renderer the note
// editor uses (katex.renderToString, output 'html' so no hidden MathML twin ends
// up in the PDF).
const MATH_SPAN_RE =
  /<span class="flowr-export-math" data-math="(inline|block)" data-latex="([^"]*)">[\s\S]*?<\/span>/g;

function unescapeAttr(s: string): string {
  return s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function renderMathSpans(html: string): string {
  if (!html.includes('flowr-export-math')) return html;
  return html.replace(MATH_SPAN_RE, (_match, mode: string, escapedLatex: string) => {
    const latex = unescapeAttr(escapedLatex);
    const display = mode === 'block';
    try {
      return katex.renderToString(latex || (display ? '\\;' : '\\text{}'), {
        displayMode: display,
        throwOnError: false,
        strict: 'ignore',
        output: 'html',
      });
    } catch {
      return `<span class="pdf-export-math-fallback">${escapeHtml(display ? `$$${latex}$$` : `$${latex}$`)}</span>`;
    }
  });
}

export function blocksToExportHtml(blocks: EditorBlock[]): string {
  return renderMathSpans(renderBlocks(blocks));
}
