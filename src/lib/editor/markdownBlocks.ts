import { EditorBlock, BlockType, BlockStyle } from '@/data/store.types';
import { generateId } from '@/data/store.helpers';

export type BlockInput = {
  type: BlockType | HeadingAlias;
  content?: string;
  style?: BlockStyle;
  checked?: boolean;
  children?: BlockInput[];
  tableData?: string[][];
  mediaUrl?: string;
  mediaCaption?: string;
};

/**
 * Heading/subheading/mono/title are BlockStyles on a 'text' block, not block
 * types — but models emit them as types (the tool schema has advertised them
 * that way), and an unrecognized type is silently dropped by normalizeBlocks.
 * Accept them as aliases so a model-authored heading survives instead of
 * vanishing from the note.
 */
type HeadingAlias = 'heading' | 'subheading' | 'mono' | 'title' | 'paragraph' | 'body';

const STYLE_ALIASES: Record<HeadingAlias, BlockStyle> = {
  heading: 'heading',
  subheading: 'subheading',
  mono: 'mono',
  title: 'title',
  paragraph: 'body',
  body: 'body',
};

export function looksLikeMarkdown(text: string): boolean {
  if (!text.trim()) return false;
  const lines = text.split('\n').filter(l => l.trim().length > 0);
  const mdLineRe = /^(\s*)(-|\*|\+|\d+\.|#{1,6} |\[[ x]\] |>|\|)/;
  const matches = lines.filter(l => mdLineRe.test(l));
  return matches.length >= 2;
}

// A pipe-delimited table row: "| a | b |" or "a | b". Requires at least one pipe.
function isTableRow(line: string): boolean {
  const t = line.trim();
  if (!t.includes('|')) return false;
  // Must look like cells, not just prose containing a stray pipe at the end.
  return /^\|?.*\|.*\|?$/.test(t) && t.replace(/[^|]/g, '').length >= 1;
}

// The separator row between header and body: "|---|:--:|---|"
function isTableSeparator(line: string): boolean {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  if (!t.includes('-')) return false;
  return t.split('|').every(cell => /^\s*:?-{1,}:?\s*$/.test(cell));
}

function parseTableSeparatorAlign(line: string): Array<'left' | 'center' | 'right' | null> {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return t.split('|').map(cell => {
    const m = /^\s*(:?)-+(:?)\s*$/.exec(cell);
    if (!m) return null;
    if (m[1] && m[2]) return 'center';
    if (m[2]) return 'right';
    if (m[1]) return 'left';
    return null;
  });
}

function splitTableCells(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map(c => c.trim());
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inlineToHtml(text: string): string {
  let s = escapeHtml(text);
  // inline code first (no further processing inside)
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  // bold
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // italic (single * or _)
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/_([^_]+)_/g, '<em>$1</em>');
  // links
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, label, url) => {
    const cleanUrl = url.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const isPill = label.startsWith('pill:');
    const displayLabel = isPill ? label.slice(5) : label;

    // Entity mentions: [@Title](flowr:type:id) — render as a mention pill,
    // never as a navigable browser link (flowr: is not a real protocol).
    // The real target lives in data-mention-ref, NOT href — the browser's
    // native status-bar link preview reads href literally and would show
    // "flowr:note:doc-…" on hover no matter how the pill is styled. href
    // stays "#" (a real, harmless anchor target) purely to keep the tag
    // a clickable/focusable <a> for accessibility and existing hover-detection
    // code that keys off tag name.
    if (cleanUrl.startsWith('flowr:')) {
      const mentionLabel = displayLabel.startsWith('@') ? displayLabel.slice(1) : displayLabel;
      return `<a href="#" data-mention-ref="${cleanUrl}" data-mention="1" class="entity-pill" contenteditable="false">${mentionLabel}</a>`;
    }

    if (isPill) {
      if (!cleanUrl.startsWith('http')) {
        // Internal entity link pill representation
        return `<a href="${cleanUrl}" data-type="entity-link" data-id="${cleanUrl}" class="entity-pill">${displayLabel}</a>`;
      }

      let faviconUrl = '';
      try {
        if (cleanUrl.startsWith('http')) {
          faviconUrl = `https://www.google.com/s2/favicons?domain=${new URL(cleanUrl).hostname}&sz=32`;
        }
      } catch (e) {}

      const faviconHtml = faviconUrl 
        ? `<span class="w-3.5 h-3.5 flex items-center justify-center shrink-0 overflow-hidden rounded-[4px] pointer-events-none"><img src="${faviconUrl}" class="w-3 h-3 object-contain select-none opacity-80" alt="" /></span>`
        : `<span class="w-3.5 h-3.5 flex items-center justify-center shrink-0 overflow-hidden pointer-events-none"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-link w-3 h-3 text-[var(--bone-100)] opacity-60 shrink-0 pointer-events-none"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg></span>`;

      return `<a href="${cleanUrl}" class="inline-link-btn px-2 py-0.5 mx-1 inline-flex items-center gap-1.5 bg-panel hover:bg-[var(--bone-5)] rounded-full text-[11px] font-bold font-sans text-[var(--bone-70)] hover:text-[var(--bone-100)] no-underline select-none border border-[var(--bone-10)] align-baseline" contenteditable="false" data-url="${cleanUrl}" data-label="${displayLabel}">${faviconHtml}<span class="max-w-[120px] truncate font-medium pointer-events-none">${displayLabel}</span></a>`;
    } else {
      return `<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer">${displayLabel}</a>`;
    }
  });
  // plain URLs
  s = s.replace(/(?<!href=")(?<!">)\b(https?:\/\/[^\s<>'")]+?)(?=[.,?!]?(?:\s|$))/gi, '<a href="$1">$1</a>');
  return s;
}

type LineKind =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'numbered'; text: string }
  | { kind: 'checklist'; checked: boolean; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'fenceOpen' }
  | { kind: 'fenceClose' }
  | { kind: 'divider' }
  | { kind: 'text'; text: string }
  | { kind: 'blank' };

function classifyLine(raw: string): { indent: number; kind: LineKind } {
  // Measure indent: normalize tabs to 2 spaces, count leading spaces, floor to 2-space levels
  const normalized = raw.replace(/\t/g, '  ');
  const spaceMatch = normalized.match(/^( *)/);
  const leadingSpaces = spaceMatch ? spaceMatch[1].length : 0;
  const indent = Math.floor(leadingSpaces / 2);
  // Strip exactly the measured indentation plus any odd trailing space
  const line = normalized.slice(leadingSpaces).trimStart();

  if (line === '') return { indent, kind: { kind: 'blank' } };
  // Flowr-only Markdown markers (dashed list, alignment, media width/grid) are
  // metadata for the solid-page editor; legacy block consumers skip them.
  if (/^<!--\s*\/?flowr:/.test(line) && line.endsWith('-->')) return { indent, kind: { kind: 'blank' } };
  if (line === '---') return { indent, kind: { kind: 'divider' } };
  if (line.startsWith('```')) return { indent, kind: { kind: 'fenceOpen' } };
  // A bare "#"/"##"/"###" with no heading text (the list-splitter above can
  // strand one when a model writes "### 1. Title") should vanish, not become
  // a literal "###"/"####"/… text block. Covers all CommonMark levels (1-6),
  // not just 1-3 — models emit #### and deeper for sub-sections.
  if (/^#{1,6}$/.test(line)) return { indent, kind: { kind: 'blank' } };

  // Levels 4-6 have no distinct block style (title/heading/subheading only),
  // so clamp them to subheading (level 3) rather than dropping to plain text.
  const h = line.match(/^(#{1,6}) (.+)/);
  if (h) return { indent, kind: { kind: 'heading', level: Math.min(h[1].length, 3) as 1|2|3, text: h[2] } };

  const check = line.match(/^([-*+]?\s+)?\[([ xX])\] (.+)/);
  if (check) return { indent, kind: { kind: 'checklist', checked: check[2].toLowerCase() === 'x', text: check[3] } };

  // Include + as a bullet marker: the mash-up splitter in parseMarkdownToBlocks
  // already breaks "+ item" onto its own line, so classifyLine must recognize
  // it too — otherwise it falls through to a text block that wedges between
  // numbered-list items and resets the rendered counter.
  const bullet = line.match(/^[-*+] (.+)/);
  if (bullet) return { indent, kind: { kind: 'bullet', text: bullet[1] } };

  // Only match numeric list markers (1., 2., 3.) - not alpha/roman which over-matches prose
  const numbered = line.match(/^\d+\. (.+)/);
  if (numbered) return { indent, kind: { kind: 'numbered', text: numbered[1] } };

  const quote = line.match(/^> (.+)/);
  if (quote) return { indent, kind: { kind: 'quote', text: quote[1] } };

  return { indent, kind: { kind: 'text', text: line } };
}

export function parseMarkdownToBlocks(md: string): EditorBlock[] {
  if (!md.trim()) return [];

  // Option C: Forgiving parser for mashed-up lists.
  // If the LLM generates "- [ ] Item 1 - [ ] Item 2" on one line, split them.
  let cleanedMd = md.replace(/(\S)\s+(-\s*\[\s*[xX ]?\s*\])/g, '$1\n$2');
  // Numbered lists: "1. ", "2. ", etc. — but ONLY when the line is a genuine
  // single-line mashup of MULTIPLE items ("Steps: 1. First 2. Second"), never
  // when a lone "N. " is just prose (a date/amount sentence boundary like
  // "Oct 24, 2025. You took…" or "…lots in 2026. This preserved…"). The signal
  // that separates the two is the presence of a SECOND "\d+.\s" marker later on
  // the same line: a real mashup has 1.…2.…; prose has one isolated number.
  // Splitting isolated numbers was injecting phantom top-level numbered items
  // that reset the rendered "1., 2., 3." counter — the exact "everything shows
  // 1./2." bug the user reported. Never split a heading like "### 1. Title".
  cleanedMd = cleanedMd
    .split('\n')
    .map(line => {
      if (/^\s*#/.test(line)) return line; // heading line — leave untouched
      // Set aside the line's OWN leading list marker ("1. ") — classifyLine
      // consumes that legitimately. A genuine single-line mashup has 2+ markers
      // AFTER it ("Steps: 1. First 2. Second"); prose that merely starts with a
      // number and later contains a date/amount ("1. …lots in 2026. This…") has
      // only that trailing lone number, which is NOT a real item boundary.
      const body = line.replace(/^(\s*)\d+\.\s+/, '$1');
      const markerCount = (body.match(/(?:^|\s)\d+\.\s/g) ?? []).length;
      if (markerCount < 2) return line; // lone number = prose, don't split
      return line.replace(/([^\s#])\s+(\d+\.\s+)/g, '$1\n$2');
    })
    .join('\n');
  // NOTE: we deliberately do NOT split "* " / "+ " mid-line. Doing so turned
  // ordinary prose ("EURUSD + EURGBP", "high conviction + calm sizing") into
  // spurious bullets — and worse, those stray bullet blocks reset numbered-list
  // counters. Genuine "* "/"+ " bullets arrive on their own line and are
  // classified directly by classifyLine; a mid-sentence + or * is prose.
  
  const lines = cleanedMd.split('\n');
  const root: EditorBlock[] = [];
  const stack: Array<{ block: EditorBlock; depth: number }> = [];
  let inFence = false;
  let fenceLines: string[] = [];
  // Lazy continuation: the last top-level list item pushed, and whether the
  // immediately-preceding source line was blank. A flush-left plain paragraph
  // that directly follows a list item (no blank line) is that item's
  // description — models routinely write it un-indented — and must nest under
  // the item, not sit between items where it would reset the render counter.
  let lastRootListItem: EditorBlock | null = null;
  let prevLineBlank = true;
  const LIST_ITEM_TYPES = new Set<BlockType>(['bulletList', 'numberedList', 'dashedList', 'checklist']);

  const pushBlock = (block: EditorBlock, depth: number) => {
    while (stack.length > 0 && stack[stack.length - 1].depth >= depth) {
      stack.pop();
    }
    if (stack.length === 0) {
      root.push(block);
    } else {
      const parent = stack[stack.length - 1].block;
      if (!parent.children) parent.children = [];
      parent.children.push(block);
    }
    stack.push({ block, depth });
  };

  for (let li = 0; li < lines.length; li++) {
    const rawLine = lines[li];
    if (inFence) {
      if (rawLine.trim() === '```') {
        inFence = false;
        const monoBlock: EditorBlock = {
          id: generateId(),
          type: 'text',
          content: fenceLines.join('\n'),
          style: 'mono',
        };
        pushBlock(monoBlock, 0);
        fenceLines = [];
      } else {
        fenceLines.push(rawLine);
      }
      continue;
    }

    // Table detection: a row, with the next line either another row or a separator.
    if (rawLine.trim().startsWith('```') === false && isTableRow(rawLine)) {
      const next = lines[li + 1];
      const startsTable = next !== undefined && (isTableSeparator(next) || isTableRow(next));
      if (startsTable) {
        const tableData: string[][] = [];
        let tableAlign: Array<'left' | 'center' | 'right' | null> | null = null;
        let j = li;
        while (j < lines.length && isTableRow(lines[j])) {
          if (isTableSeparator(lines[j])) {
            if (!tableAlign) tableAlign = parseTableSeparatorAlign(lines[j]);
          } else {
            tableData.push(splitTableCells(lines[j]).map(inlineToHtml));
          }
          j++;
        }
        if (tableData.length > 0) {
          const cols = Math.max(...tableData.map(r => r.length));
          const normalized = tableData.map(r => {
            const row = [...r];
            while (row.length < cols) row.push('');
            return row;
          });
          if (tableAlign && !tableAlign.some(a => a !== null)) tableAlign = null;
          pushBlock({
            id: generateId(),
            type: 'table',
            content: '',
            tableData: normalized,
            ...(tableAlign ? { tableAlign } : {}),
          }, 0);
          li = j - 1;
          continue;
        }
      }
    }

    const { indent, kind } = classifyLine(rawLine);

    if (kind.kind === 'blank') { prevLineBlank = true; continue; }
    if (kind.kind === 'fenceOpen') { inFence = true; fenceLines = []; prevLineBlank = false; continue; }
    if (kind.kind === 'fenceClose') { inFence = false; prevLineBlank = false; continue; }

    let block: EditorBlock;

    switch (kind.kind) {
      case 'heading': {
        const styleMap: Record<1|2|3, BlockStyle> = { 1: 'title', 2: 'heading', 3: 'subheading' };
        block = { id: generateId(), type: 'text', content: inlineToHtml(kind.text), style: styleMap[kind.level] };
        break;
      }
      case 'bullet':
        block = { id: generateId(), type: 'bulletList', content: inlineToHtml(kind.text) };
        break;
      case 'numbered':
        block = { id: generateId(), type: 'numberedList', content: inlineToHtml(kind.text) };
        break;
      case 'checklist':
        block = { id: generateId(), type: 'checklist', content: inlineToHtml(kind.text), checked: kind.checked };
        break;
      case 'quote':
        block = { id: generateId(), type: 'quote', content: inlineToHtml(kind.text) };
        break;
      case 'divider':
        block = { id: generateId(), type: 'divider', content: '' };
        break;
      case 'text':
      default:
        block = { id: generateId(), type: 'text', content: inlineToHtml(kind.text), style: 'body' };
        break;
    }

    // Lazy continuation: a flush-left body paragraph immediately after a
    // top-level list item (no blank line between) is that item's description.
    // Attach it as the item's child so it never sits between items as a
    // counter-resetting sibling. Anything else — a blank line before it, an
    // indented line (already nested), or a list item itself — is untouched.
    if (
      kind.kind === 'text' &&
      indent === 0 &&
      !prevLineBlank &&
      lastRootListItem !== null &&
      stack.length > 0 &&
      stack[stack.length - 1].block === lastRootListItem
    ) {
      if (!lastRootListItem.children) lastRootListItem.children = [];
      lastRootListItem.children.push(block);
    } else {
      pushBlock(block, indent);
      if (indent === 0 && LIST_ITEM_TYPES.has(block.type)) {
        lastRootListItem = block;
      } else if (indent === 0) {
        lastRootListItem = null;
      }
    }

    prevLineBlank = false;
  }

  return root;
}

function htmlToText(html: string): string {
  let s = html;

  // Mention pills round-trip as [@Title](flowr:type:id) — must run before the
  // generic entity-pill rules below, since these anchors also carry
  // class="entity-pill" and would otherwise be swallowed by those rules first.
  // The real target lives in data-mention-ref, not href (href is "#" so the
  // browser's native status-bar preview doesn't show the raw flowr: id).
  // Notes saved before this change still have href="flowr:type:id" and no
  // data-mention-ref — the third rule below keeps those round-tripping.
  s = s.replace(/<a[^>]*data-mention-ref="(flowr:[^"]*)"[^>]*>([^<]*)<\/a>/g, '[@$2]($1)');
  s = s.replace(/<a[^>]*data-mention="1"[^>]*data-mention-ref="(flowr:[^"]*)"[^>]*>([^<]*)<\/a>/g, '[@$2]($1)');
  s = s.replace(/<a[^>]*data-mention="1"[^>]*href="(flowr:[^"]*)"[^>]*>([^<]*)<\/a>/g, '[@$2]($1)');
  s = s.replace(/<a[^>]*href="(flowr:[^"]*)"[^>]*data-mention="1"[^>]*>([^<]*)<\/a>/g, '[@$2]($1)');

  // Convert custom entity-pill links back to standard markdown link syntax with 'pill:' prefix
  s = s.replace(/<a[^>]*class="[^"]*entity-pill[^"]*"[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g, '[pill:$2]($1)');
  s = s.replace(/<a[^>]*href="([^"]*)"[^>]*class="[^"]*entity-pill[^"]*"[^>]*>([^<]*)<\/a>/g, '[pill:$2]($1)');
  
  // Convert custom inline-link-btn tags back to standard markdown link syntax with 'pill:' prefix
  s = s.replace(/<a[^>]*class="[^"]*inline-link-btn[^"]*"[^>]*data-url="([^"]*)"[^>]*data-label="([^"]*)"[^>]*>.*?<\/a>/g, '[pill:$2]($1)');
  s = s.replace(/<a[^>]*class="[^"]*inline-link-btn[^"]*"[^>]*href="([^"]*)"[^>]*data-label="([^"]*)"[^>]*>.*?<\/a>/g, '[pill:$2]($1)');
  s = s.replace(/<a[^>]*class="[^"]*inline-link-btn[^"]*"[^>]*href="([^"]*)"[^>]*>.*?<span[^>]*>([^<]*)<\/span><\/a>/g, '[pill:$2]($1)');

  return s
    .replace(/<strong>(.*?)<\/strong>/g, '**$1**')
    .replace(/<em>(.*?)<\/em>/g, '*$1*')
    .replace(/<code>(.*?)<\/code>/g, '`$1`')
    .replace(/<a href="([^"]+)">([^<]+)<\/a>/g, '[$2]($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

const LIST_TYPES = new Set<BlockType>(['bulletList', 'dashedList', 'numberedList', 'checklist']);

// Renders a list block the way ListBlock.tsx's flattenRows/RowEl marker()
// walk it for on-screen display: a block's direct children are SAME-depth
// siblings, not indented — only a child's own children go one level deeper.
// Numbered lists restart their counter per depth (RowEl resets `count` on
// any shallower row) and cycle counter style by depth % 3: arabic/alpha/roman.
function serializeListRow(row: EditorBlock, depth: number, counters: Map<number, number>): string {
  const indent = '  '.repeat(depth);
  if (row.type === 'numberedList') {
    const n = (counters.get(depth) ?? 0) + 1;
    counters.set(depth, n);
    const style = depth % 3 === 0 ? 'arabic' : depth % 3 === 1 ? 'alpha' : 'roman';
    return `${indent}${formatCounter(n, style)}. ${htmlToText(row.content)}`;
  }
  if (row.type === 'checklist') return `${indent}[${row.checked ? 'x' : ' '}] ${htmlToText(row.content)}`;
  return `${indent}- ${htmlToText(row.content)}`;
}

function walkListRows(items: EditorBlock[], depth: number, counters: Map<number, number>): string[] {
  const lines: string[] = [];
  for (const item of items) {
    lines.push(serializeListRow(item, depth, counters));
    if (item.children && item.children.length > 0) {
      lines.push(...walkListRows(item.children, depth + 1, counters));
    }
  }
  return lines;
}

// b's OWN direct children are same-depth siblings of b (flattenRows calls
// walk(block.children, 0) — not depth+1), so seed the walk with b itself
// at `depth`, then its children also at `depth` (not depth+1).
function serializeListRows(b: EditorBlock, depth: number, counters: Map<number, number>): string[] {
  const lines = [serializeListRow(b, depth, counters)];
  if (b.children && b.children.length > 0) {
    lines.push(...walkListRows(b.children, depth, counters));
  }
  return lines;
}

function serializeBlocks(blocks: EditorBlock[], depth: number, startIndex: number = 1): string {
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  let numberedIndex = startIndex;
  for (const b of blocks) {
    if (LIST_TYPES.has(b.type)) {
      const counters = new Map<number, number>();
      if (b.type === 'numberedList') counters.set(depth, numberedIndex - 1);
      lines.push(...serializeListRows(b, depth, counters));
      numberedIndex = b.type === 'numberedList' ? (counters.get(depth) ?? 0) + 1 : 1;
      continue;
    }

    let line: string;
    switch (b.type) {
      case 'quote':
        line = `${indent}> ${htmlToText(b.content)}`;
        break;
      case 'divider':
        line = `${indent}---`;
        break;
      case 'table': {
        const data = b.tableData ?? [];
        if (data.length === 0) { line = ''; break; }
        const cols = Math.max(...data.map(r => r.length));
        const rowToMd = (row: string[]) => {
          const cells = [...row];
          while (cells.length < cols) cells.push('');
          return `${indent}| ${cells.map(c => htmlToText(c)).join(' | ')} |`;
        };
        const out = [rowToMd(data[0]), `${indent}|${' --- |'.repeat(cols)}`];
        for (let i = 1; i < data.length; i++) out.push(rowToMd(data[i]));
        line = out.join('\n');
        break;
      }
      case 'text':
        if (b.style === 'title') line = `${indent}# ${htmlToText(b.content)}`;
        else if (b.style === 'heading') line = `${indent}## ${htmlToText(b.content)}`;
        else if (b.style === 'subheading') line = `${indent}### ${htmlToText(b.content)}`;
        else if (b.style === 'mono') line = `${indent}\`\`\`\n${b.content}\n${indent}\`\`\``;
        else line = `${indent}${htmlToText(b.content)}`;
        break;
      case 'image':
      case 'video':
        if (b.mediaItems && b.mediaItems.length > 1) {
          line = b.mediaItems.filter(it => it.mediaUrl)
            .map(it => `${indent}![${htmlToText(it.mediaCaption ?? '')}](${it.mediaUrl})`)
            .join('\n');
        } else {
          line = b.mediaUrl ? `${indent}![${htmlToText(b.mediaCaption ?? '')}](${b.mediaUrl})` : '';
        }
        break;
      default:
        line = `${indent}${htmlToText(b.content)}`;
    }
    lines.push(line);
    if (b.children && b.children.length > 0) {
      lines.push(serializeBlocks(b.children, depth + 1, 1));
    }
  }
  return lines.join('\n');
}

export function blocksToMarkdown(blocks: EditorBlock[]): string {
  if (!blocks.length) return '';
  return serializeBlocks(blocks, 0);
}

function listWrapperTag(type: BlockType): 'ul' | 'ol' {
  return type === 'numberedList' ? 'ol' : 'ul';
}

function rowLiHtml(row: EditorBlock): string {
  return row.type === 'checklist'
    ? `<input type="checkbox"${row.checked ? ' checked' : ''} disabled> ${row.content}`
    : row.content;
}

// Mirrors ListBlock.tsx's flattenRows walk (see walkListRows above): a list
// block's direct children are same-level siblings, not nested — only a
// child's OWN children (a genuinely deeper row) render as a nested list.
// `items` here are already-flat siblings; only recurse into a nested <ul>
// for an item's own children.
function walkListItemsHtml(items: EditorBlock[], tag: 'ul' | 'ol', style: string): string {
  return items.map(item => {
    const nested = item.children && item.children.length > 0
      ? `<${tag}${style}>${walkListItemsHtml(item.children, tag, style)}</${tag}>`
      : '';
    return `<li>${rowLiHtml(item)}${nested}</li>`;
  }).join('');
}

function blocksToHtmlInner(blocks: EditorBlock[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (LIST_TYPES.has(b.type)) {
      const runType = b.type;
      const run: EditorBlock[] = [];
      while (i < blocks.length && blocks[i].type === runType) {
        run.push(blocks[i]);
        i++;
      }
      const tag = listWrapperTag(runType);
      const style = runType === 'checklist' ? ' style="list-style:none;padding-left:0;"' : '';
      // Each top-level list block's own direct children are its siblings
      // within the SAME <ul>, not nested inside its <li> — flatten them
      // into the run alongside it before walking.
      const rows = run.flatMap(b2 => [{ ...b2, children: undefined }, ...(b2.children ?? [])]);
      out.push(`<${tag}${style}>${walkListItemsHtml(rows, tag, style)}</${tag}>`);
      continue;
    }

    switch (b.type) {
      case 'quote':
        out.push(`<blockquote>${b.content}</blockquote>`);
        break;
      case 'divider':
        out.push('<hr>');
        break;
      case 'table': {
        const data = b.tableData ?? [];
        if (data.length === 0) break;
        const rowHtml = (row: string[], cellTag: 'th' | 'td') =>
          `<tr>${row.map(c => `<${cellTag}>${c}</${cellTag}>`).join('')}</tr>`;
        const body = data.slice(1).map(r => rowHtml(r, 'td')).join('');
        out.push(`<table><thead>${rowHtml(data[0], 'th')}</thead><tbody>${body}</tbody></table>`);
        break;
      }
      case 'text':
        if (b.style === 'title') out.push(`<h1>${b.content}</h1>`);
        else if (b.style === 'heading') out.push(`<h2>${b.content}</h2>`);
        else if (b.style === 'subheading') out.push(`<h3>${b.content}</h3>`);
        else if (b.style === 'mono') out.push(`<pre><code>${escapeHtml(b.content)}</code></pre>`);
        else out.push(`<p>${b.content}</p>`);
        break;
      case 'image':
      case 'video': {
        if (b.mediaItems && b.mediaItems.length > 1) {
          const cells = b.mediaItems.filter(it => it.mediaUrl).map(it =>
            it.mediaType === 'video'
              ? `<figure><video src="${escapeHtml(it.mediaUrl!)}" controls></video></figure>`
              : `<figure><img src="${escapeHtml(it.mediaUrl!)}" alt=""></figure>`
          ).join('');
          out.push(`<div class="media-grid">${cells}</div>`);
        } else if (b.mediaUrl) {
          const isVideo = b.mediaType === 'video' || b.type === 'video';
          const tag = isVideo ? 'video' : 'img';
          const extra = isVideo ? ' controls' : ' alt=""';
          out.push(`<figure><${tag} src="${escapeHtml(b.mediaUrl)}"${extra} />${b.mediaCaption ? `<figcaption>${escapeHtml(b.mediaCaption)}</figcaption>` : ''}</figure>`);
        }
        break;
      }
      default:
        out.push(`<p>${b.content}</p>`);
    }
    i++;
  }
  return out.join('');
}

export function blocksToHtml(blocks: EditorBlock[]): string {
  if (!blocks.length) return '';
  return blocksToHtmlInner(blocks);
}

const VALID_TYPES = new Set<BlockType>([
  'text', 'checklist', 'bulletList', 'dashedList', 'numberedList',
  'quote', 'divider',
  'table', 'image', 'video', 'shape', 'frame', 'link',
]);

function normalizeBlocksInner(input: BlockInput[], depth: number): EditorBlock[] {
  if (depth > 20) throw new Error('Block tree depth exceeds maximum of 20');
  const result: EditorBlock[] = [];
  for (const raw of input) {
    const alias = STYLE_ALIASES[raw.type as HeadingAlias];
    const type = (alias ? 'text' : raw.type) as BlockType;
    if (!VALID_TYPES.has(type)) continue;
    const block: EditorBlock = {
      id: generateId(),
      type,
      content: raw.content ?? '',
      style: alias ?? raw.style,
      checked: raw.checked,
    };
    // Payload for table/image blocks — the model is told to send these, and
    // dropping them leaves a table or image block with nothing in it.
    if (Array.isArray(raw.tableData)) block.tableData = raw.tableData;
    if (raw.mediaUrl) {
      block.mediaUrl = raw.mediaUrl;
      if (type === 'image') block.mediaType = 'image';
    }
    if (raw.mediaCaption) block.mediaCaption = raw.mediaCaption;
    if (raw.children && raw.children.length > 0) {
      block.children = normalizeBlocksInner(raw.children, depth + 1);
    }
    result.push(block);
  }
  return result;
}

export function normalizeBlocks(input: BlockInput[]): EditorBlock[] {
  return normalizeBlocksInner(input, 0);
}

export function formatCounter(n: number, style: 'arabic' | 'alpha' | 'roman'): string {
  if (style === 'arabic') return String(n);

  if (style === 'alpha') {
    let result = '';
    let num = n;
    while (num > 0) {
      num--;
      result = String.fromCharCode(97 + (num % 26)) + result;
      num = Math.floor(num / 26);
    }
    return result;
  }

  // roman
  const vals = [1000,900,500,400,100,90,50,40,10,9,5,4,1];
  const syms = ['m','cm','d','cd','c','xc','l','xl','x','ix','v','iv','i'];
  let result = '';
  let num = n;
  for (let i = 0; i < vals.length; i++) {
    while (num >= vals[i]) {
      result += syms[i];
      num -= vals[i];
    }
  }
  return result;
}
