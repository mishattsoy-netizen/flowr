import type { NoteDoc, NoteMark, NoteNode } from './types';
import { NOTE_MARK_ORDER, NOTE_NODE } from './types';

/**
 * Flowr note Markdown ↔ Tiptap JSON codec (Phase 0).
 *
 * Standard structures use ordinary Markdown/GFM. Flowr-only structures keep a
 * readable Markdown fallback and an invisible HTML-comment marker so the vault
 * stays readable for other agents and lossless for Flowr:
 *
 *   dashed list       <!-- flowr:list=dashed --> before a normal `- ` list
 *   alignment         <!-- flowr:align=center --> before a block
 *   media width       <!-- flowr:media width=2 --> before an image/video
 *   media grid        <!-- flowr:media-grid width=2 --> images/videos <!-- /flowr:media-grid -->
 *   video             <video src="..." controls></video>
 *   underline/strike  <u>…</u> / <s>…</s>
 *   inline colors     <span style="color:#…;background-color:#…">…</span>
 *   mentions/pills    [@Title](flowr:type:id), [pill:Label](url/id)
 *
 * Frontmatter is not part of the body passed here (the vault repo strips it).
 * Block ids are not persisted in Markdown; the editor adds session ids in Phase 1.
 */

// ───────────────────────────── helpers ─────────────────────────────

const escHtmlAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const escapeMdText = (s: string) =>
  s.replace(/[\\*_`[\]~<]/g, '\\$&').replace(/\s*\n\s*/g, ' ');

const unescapeMd = (s: string) => s.replace(/\\(.)/g, '$1');

const MARK_RANK = new Map<string, number>(NOTE_MARK_ORDER.map((name, index) => [name, index]));

function mark(type: string, attrs?: Record<string, unknown>): NoteMark {
  return attrs && Object.keys(attrs).length ? { type, attrs } : { type };
}

function normalizeMarks(marks: NoteMark[]): NoteMark[] {
  const byType = new Map<string, NoteMark>();
  for (const m of marks) {
    const existing = byType.get(m.type);
    if (existing) {
      byType.set(m.type, { type: m.type, attrs: { ...(existing.attrs ?? {}), ...(m.attrs ?? {}) } });
    } else {
      byType.set(m.type, m);
    }
  }
  return [...byType.values()].sort(
    (a, b) => (MARK_RANK.get(a.type) ?? 99) - (MARK_RANK.get(b.type) ?? 99),
  );
}

function addMark(marks: NoteMark[], next: NoteMark): NoteMark[] {
  return normalizeMarks([...marks, next]);
}

function textNode(text: string, marks: NoteMark[]): NoteNode {
  const node: NoteNode = { type: 'text', text };
  const normalized = normalizeMarks(marks);
  if (normalized.length) node.marks = normalized;
  return node;
}

const safeColor = (raw: string): string | null => {
  const value = raw.trim();
  if (!value || value.length > 64) return null;
  if (/^#[0-9a-fA-F]{3,8}$/.test(value)) return value;
  if (/^(?:rgb|rgba|hsl|hsla)\(\s*[0-9.,%\s/deg]+\)$/i.test(value)) return value;
  if (/^[a-zA-Z]{3,20}$/.test(value)) return value;
  return null;
};

// ───────────────────────────── markdown → JSON: inline ─────────────────────────────

interface LinkMatch {
  label: string;
  url: string;
  end: number;
}

function findUnescaped(s: string, token: string, from: number): number {
  let i = s.indexOf(token, from);
  while (i !== -1 && i > 0 && s[i - 1] === '\\') i = s.indexOf(token, i + 1);
  return i;
}

function findUnderscoreClose(s: string, from: number): number {
  let i = s.indexOf('_', from);
  while (i !== -1) {
    const escaped = i > 0 && s[i - 1] === '\\';
    const intraword = /\w/.test(s[i + 1] ?? '');
    if (!escaped && !intraword) return i;
    i = s.indexOf('_', i + 1);
  }
  return -1;
}

function matchLinkAt(s: string, i: number): LinkMatch | null {
  let j = i + 1;
  let depth = 0;
  for (; j < s.length; j++) {
    if (s[j] === '\\') {
      j++;
      continue;
    }
    if (s[j] === '[') depth++;
    else if (s[j] === ']' && depth-- === 0) break;
  }
  if (j >= s.length || s[j + 1] !== '(') return null;
  let k = j + 2;
  while (k < s.length && s[k] === ' ') k++;
  let url = '';
  if (s[k] === '<') {
    const close = findUnescaped(s, '>', k + 1);
    if (close === -1) return null;
    url = s.slice(k + 1, close);
    k = close + 1;
    while (k < s.length && s[k] === ' ') k++;
    if (s[k] !== ')') return null;
    return { label: s.slice(i + 1, j), url: unescapeMd(url), end: k + 1 };
  }
  let parens = 0;
  let urlEnd = k;
  for (; k < s.length; k++) {
    if (s[k] === '\\') {
      k++;
      continue;
    }
    if (s[k] === '(') parens++;
    else if (s[k] === ')' && parens-- === 0) break;
  }
  if (k >= s.length) return null;
  urlEnd = k;
  url = s.slice(j + 2, urlEnd).trim();
  return { label: s.slice(i + 1, j), url: unescapeMd(url), end: k + 1 };
}

function findClosingTag(s: string, tag: string, from: number): { innerEnd: number; after: number } | null {
  const re = new RegExp(`<(\\/?)(${tag})\\b[^>]*>`, 'gi');
  re.lastIndex = from;
  let depth = 1;
  for (;;) {
    const m = re.exec(s);
    if (!m) return null;
    if (m[1]) {
      depth--;
      if (depth === 0) return { innerEnd: m.index, after: re.lastIndex };
    } else {
      depth++;
    }
  }
}

function parseStyleAttr(raw: string): { color?: string; backgroundColor?: string } | null {
  const attrs = raw.trim();
  if (!attrs) return null;
  const styleAttr = /style\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
  const styleText = styleAttr ? (styleAttr[1] ?? styleAttr[2] ?? '') : '';
  if (!styleText) return null;
  const out: { color?: string; backgroundColor?: string } = {};
  const re = /(^|;)\s*([a-zA-Z-]+)\s*:\s*([^;]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(styleText))) {
    const key = m[2].toLowerCase();
    const value = m[3].trim();
    if (key === 'color') {
      const safe = safeColor(value);
      if (safe) out.color = safe;
    } else if (key === 'background-color' || key === 'background') {
      const safe = safeColor(value);
      if (safe) out.backgroundColor = safe;
    }
  }
  return out.color || out.backgroundColor ? out : null;
}

function parseInlineNodes(s: string, marks: NoteMark[] = []): NoteNode[] {
  const out: NoteNode[] = [];
  let buf = '';

  const flush = () => {
    if (!buf) return;
    const node = textNode(buf, marks);
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.type === 'text' &&
      JSON.stringify(prev.marks ?? []) === JSON.stringify(node.marks ?? [])
    ) {
      prev.text = (prev.text ?? '') + (node.text ?? '');
    } else {
      out.push(node);
    }
    buf = '';
  };

  const pushNodes = (nodes: NoteNode[]) => {
    flush();
    for (const node of nodes) {
      const prev = out[out.length - 1];
      if (
        prev &&
        prev.type === 'text' &&
        node.type === 'text' &&
        JSON.stringify(prev.marks ?? []) === JSON.stringify(node.marks ?? [])
      ) {
        prev.text = (prev.text ?? '') + (node.text ?? '');
      } else {
        out.push(node);
      }
    }
  };

  let i = 0;
  while (i < s.length) {
    const c = s[i];

    if (c === '\\' && i + 1 < s.length) {
      buf += s[i + 1];
      i += 2;
      continue;
    }

    if (c === '`') {
      let run = 1;
      while (s[i + run] === '`') run++;
      const close = findUnescaped(s, '`'.repeat(run), i + run);
      if (close > -1) {
        let content = s.slice(i + run, close);
        if (/^ .+ $/.test(content)) content = content.slice(1, -1);
        flush();
        pushNodes([textNode(content, addMark(marks, mark('code')))]);
        i = close + run;
        continue;
      }
      buf += c;
      i++;
      continue;
    }

    if (c === '<') {
      const br = /^<br\s*\/?>/i.exec(s.slice(i));
      if (br) {
        flush();
        out.push({ type: NOTE_NODE.hardBreak });
        i += br[0].length;
        continue;
      }
      const open = /^<(u|s|del|ins|strong|b|em|i|span|code)(\s[^>]*)?>/i.exec(s.slice(i));
      if (open) {
        const tag = open[1].toLowerCase();
        const close = findClosingTag(s, tag, i + open[0].length);
        if (close) {
          const inner = s.slice(i + open[0].length, close.innerEnd);
          flush();
          if (tag === 'code') {
            pushNodes([textNode(inner, addMark(marks, mark('code')))]);
          } else if (tag === 'span') {
            const style = parseStyleAttr(open[2] ?? '');
            const nextMarks = style ? addMark(marks, mark('textStyle', style)) : marks;
            pushNodes(parseInlineNodes(inner, nextMarks));
          } else {
            const map: Record<string, string> = {
              u: 'underline',
              ins: 'underline',
              s: 'strike',
              del: 'strike',
              strong: 'bold',
              b: 'bold',
              em: 'italic',
              i: 'italic',
            };
            pushNodes(parseInlineNodes(inner, addMark(marks, mark(map[tag] ?? 'bold'))));
          }
          i = close.after;
          continue;
        }
      }
    }

    if (c === '~' && s[i + 1] === '~') {
      const end = findUnescaped(s, '~~', i + 2);
      if (end > -1 && s[i + 2] && !/\s/.test(s[i + 2]) && !/\s/.test(s[end - 1] ?? '')) {
        flush();
        pushNodes(parseInlineNodes(s.slice(i + 2, end), addMark(marks, mark('strike'))));
        i = end + 2;
        continue;
      }
    }

    if (c === '*') {
      if (s[i + 1] === '*') {
        const nextOk = s[i + 2] !== undefined && !/\s/.test(s[i + 2]);
        let end = findUnescaped(s, '**', i + 2);
        while (end > -1 && /\s/.test(s[end - 1] ?? '')) end = findUnescaped(s, '**', end + 1);
        if (end > -1 && nextOk) {
          flush();
          pushNodes(parseInlineNodes(s.slice(i + 2, end), addMark(marks, mark('bold'))));
          i = end + 2;
          continue;
        }
      }
      const next = s[i + 1] ?? '';
      if (next && !/\s/.test(next) && next !== '*') {
        let end = findUnescaped(s, '*', i + 1);
        while (end > -1 && /\s/.test(s[end - 1] ?? '')) end = findUnescaped(s, '*', end + 1);
        if (end > -1) {
          flush();
          pushNodes(parseInlineNodes(s.slice(i + 1, end), addMark(marks, mark('italic'))));
          i = end + 1;
          continue;
        }
      }
    }

    if (c === '_') {
      const prev = i > 0 ? s[i - 1] : '';
      const next = s[i + 1] ?? '';
      if (s[i + 1] === '_') {
        const nextOk = s[i + 2] !== undefined && !/\s/.test(s[i + 2]);
        let end = findUnescaped(s, '__', i + 2);
        while (end > -1 && /\s/.test(s[end - 1] ?? '')) end = findUnescaped(s, '__', end + 1);
        if (end > -1 && nextOk && !/\w/.test(prev)) {
          flush();
          pushNodes(parseInlineNodes(s.slice(i + 2, end), addMark(marks, mark('bold'))));
          i = end + 2;
          continue;
        }
      }
      if (next && !/\s/.test(next) && next !== '_' && !/\w/.test(prev)) {
        let end = findUnderscoreClose(s, i + 1);
        while (end > -1 && /\s/.test(s[end - 1] ?? '')) end = findUnderscoreClose(s, end + 1);
        if (end > -1) {
          flush();
          pushNodes(parseInlineNodes(s.slice(i + 1, end), addMark(marks, mark('italic'))));
          i = end + 1;
          continue;
        }
      }
    }

    if (c === '$') {
      const double = s[i + 1] === '$';
      const token = double ? '$$' : '$';
      const end = findUnescaped(s, token, i + token.length);
      if (
        end > -1 &&
        s[i + token.length] &&
        !/\s/.test(s[i + token.length]) &&
        !/\s/.test(s[end - 1] ?? '')
      ) {
        flush();
        out.push({
          type: NOTE_NODE.inlineMath,
          attrs: { latex: s.slice(i + token.length, end) },
        });
        i = end + token.length;
        continue;
      }
    }

    if (c === '[') {
      const link = matchLinkAt(s, i);
      if (link) {
        flush();
        if (link.url.startsWith('flowr:')) {
          const label = unescapeMd(link.label).replace(/^@/, '').trim();
          out.push({
            type: NOTE_NODE.flowrRef,
            attrs: { kind: 'mention', ref: link.url, label },
          });
        } else if (link.label.startsWith('pill:')) {
          const label = unescapeMd(link.label.slice(5));
          const kind = /^https?:\/\//i.test(link.url) ? 'link' : 'entity';
          out.push({
            type: NOTE_NODE.flowrRef,
            attrs: { kind, ref: link.url, label },
          });
        } else {
          pushNodes(parseInlineNodes(link.label, addMark(marks, mark('link', { href: link.url }))));
        }
        i = link.end;
        continue;
      }
    }

    if (
      (c === 'h' || c === 'H') &&
      /^https?:\/\//i.test(s.slice(i)) &&
      (i === 0 || /[\s([]/.test(s[i - 1]))
    ) {
      const m = /^https?:\/\/[^\s<>"')]+/.exec(s.slice(i));
      if (m) {
        const url = m[0].replace(/[.,;:!?]+$/, '');
        flush();
        pushNodes([textNode(url, addMark(marks, mark('link', { href: url })))]);
        i += url.length;
        continue;
      }
    }

    buf += c;
    i++;
  }
  flush();
  return out;
}

/** Markdown inline text → Tiptap inline nodes. */
export function markdownInlineToNodes(md: string): NoteNode[] {
  return parseInlineNodes(md);
}

// ───────────────────────────── JSON → markdown: inline ─────────────────────────────

function codeSpan(text: string): string {
  const runs = [...text.matchAll(/`+/g)].map((m) => m[0].length);
  const fence = '`'.repeat(runs.length ? Math.max(...runs) + 1 : 1);
  const needsPad = /^[` ]|[` ]$/.test(text);
  return needsPad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function attrString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

interface RenderMark {
  key: string;
  type: string;
  attrs?: Record<string, unknown>;
  html?: boolean;
}

function markKeyOf(m: NoteMark): string | null {
  if (m.type === 'link' || m.type === 'code') return null;
  if (m.type === 'textStyle') {
    const color = safeColor(attrString(m.attrs?.color));
    const backgroundColor = safeColor(attrString(m.attrs?.backgroundColor));
    if (!color && !backgroundColor) return null;
    return `textStyle:${JSON.stringify({
      ...(color ? { color } : {}),
      ...(backgroundColor ? { backgroundColor } : {}),
    })}`;
  }
  return `${m.type}:${JSON.stringify(m.attrs ?? {})}`;
}

function stackMarks(node: NoteNode): RenderMark[] {
  const out: RenderMark[] = [];
  for (const m of node.marks ?? []) {
    const key = markKeyOf(m);
    if (!key) continue;
    if (m.type === 'textStyle') {
      const color = safeColor(attrString(m.attrs?.color));
      const backgroundColor = safeColor(attrString(m.attrs?.backgroundColor));
      const attrs = {
        ...(color ? { color } : {}),
        ...(backgroundColor ? { backgroundColor } : {}),
      };
      out.push({ key, type: m.type, attrs });
    } else {
      out.push({ key, type: m.type, attrs: m.attrs });
    }
  }
  return out.sort(
    (a, b) => (MARK_RANK.get(a.type) ?? 99) - (MARK_RANK.get(b.type) ?? 99),
  );
}

/** Markdown emphasis delimiters cannot sit next to whitespace; use HTML for that run instead. */
function markRunNeedsHtml(nodes: NoteNode[], start: number, markKey: string): boolean {
  let first = '';
  let last = '';
  let seen = false;
  for (let i = start; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.type !== 'text') break;
    if (!(node.marks ?? []).some((m) => markKeyOf(m) === markKey)) break;
    const text = node.text ?? '';
    if (!seen) first = text;
    last = text;
    seen = true;
  }
  if (!seen || !first || !last) return true;
  return /^\s/.test(first) || /\s$/.test(last);
}

function styleAttrString(attrs?: Record<string, unknown>): string {
  const color = safeColor(attrString(attrs?.color));
  const bg = safeColor(attrString(attrs?.backgroundColor));
  const parts: string[] = [];
  if (color) parts.push(`color:${color}`);
  if (bg) parts.push(`background-color:${bg}`);
  return parts.join(';');
}

function openMark(mark: RenderMark, stack: RenderMark[]): string {
  switch (mark.type) {
    case 'bold':
      return mark.html ? '<strong>' : '**';
    case 'italic':
      return mark.html ? '<em>' : stack.some((m) => m.type === 'bold') ? '_' : '*';
    case 'underline':
      return '<u>';
    case 'strike':
      return '<s>';
    case 'textStyle': {
      const style = styleAttrString(mark.attrs);
      return style ? `<span style="${escHtmlAttr(style)}">` : '';
    }
    default:
      return '';
  }
}

function closeMark(mark: RenderMark, stack: RenderMark[]): string {
  switch (mark.type) {
    case 'bold':
      return mark.html ? '</strong>' : '**';
    case 'italic':
      return mark.html ? '</em>' : stack.some((m) => m.type === 'bold') ? '_' : '*';
    case 'underline':
      return '</u>';
    case 'strike':
      return '</s>';
    case 'textStyle':
      return styleAttrString(mark.attrs) ? '</span>' : '';
    default:
      return '';
  }
}

function renderTextContent(node: NoteNode): string {
  const raw = node.text ?? '';
  const isCode = (node.marks ?? []).some((m) => m.type === 'code');
  return isCode ? codeSpan(raw) : escapeMdText(raw);
}

function serializeLinkUrl(url: string): string {
  return /[\s()<>]/.test(url) ? `<${url.replace(/\\/g, '\\\\').replace(/>/g, '\\>')}>` : url;
}

function serializeInlineSequence(nodes: NoteNode[], includeLinks: boolean): string {
  let out = '';
  let stack: RenderMark[] = [];
  let i = 0;

  const closeTo = (common: number) => {
    for (let idx = stack.length - 1; idx >= common; idx--) {
      out += closeMark(stack[idx], stack);
    }
    stack = stack.slice(0, common);
  };

  while (i < nodes.length) {
    const node = nodes[i];

    if (node.type === 'text') {
      const link = includeLinks
        ? node.marks?.find((m) => m.type === 'link')
        : undefined;
      if (link) {
        const href = attrString(link.attrs?.href);
        closeTo(0);
        const group: NoteNode[] = [];
        while (i < nodes.length && nodes[i].type === 'text') {
          const nextLink = nodes[i].marks?.find((m) => m.type === 'link');
          if (!nextLink || attrString(nextLink.attrs?.href) !== href) break;
          group.push(nodes[i]);
          i++;
        }
        const inner = serializeInlineSequence(group, false);
        out += `[${inner || escapeMdText(href)}](${serializeLinkUrl(href)})`;
        continue;
      }

      const target = stackMarks(node);
      let common = 0;
      while (common < stack.length && common < target.length && stack[common].key === target[common].key) {
        common++;
      }
      closeTo(common);
      for (let idx = stack.length; idx < target.length; idx++) {
        const mark = { ...target[idx] };
        if (
          (mark.type === 'bold' || mark.type === 'italic') &&
          markRunNeedsHtml(nodes, i, mark.key)
        ) {
          mark.html = true;
        }
        out += openMark(mark, target);
        stack.push(mark);
      }
      out += renderTextContent(node);
      i++;
      continue;
    }

    closeTo(0);
    if (node.type === NOTE_NODE.flowrRef) {
      const kind = attrString(node.attrs?.kind) || 'mention';
      const ref = attrString(node.attrs?.ref);
      const label = attrString(node.attrs?.label);
      if (kind === 'mention') out += `[@${escapeMdText(label)}](${ref})`;
      else out += `[pill:${escapeMdText(label)}](${ref})`;
    } else if (node.type === NOTE_NODE.hardBreak) {
      out += '<br>';
    } else if (node.type === NOTE_NODE.inlineMath) {
      const latex = attrString(node.attrs?.latex);
      const delim = latex.includes('$') ? '$$' : '$';
      out += `${delim}${latex}${delim}`;
    } else {
      out += serializeInlineSequence(node.content ?? [], includeLinks);
    }
    i++;
  }

  closeTo(0);
  return out;
}

function serializeInlineNodes(nodes: NoteNode[]): string {
  return serializeInlineSequence(nodes, true);
}

// ───────────────────────────── markdown → JSON: blocks ─────────────────────────────

type ListKind = 'bulletList' | 'dashedList' | 'numberedList' | 'checklist';
type TableColumnAlign = 'left' | 'center' | 'right' | null;

interface RawEntry {
  kind:
    | 'paragraph'
    | 'heading'
    | 'quote'
    | 'divider'
    | 'table'
    | 'codeBlock'
    | 'image'
    | 'video'
    | 'mediaGrid'
    | 'mathBlock'
    | 'list';
  depth: number;
  textAlign?: string;
  // heading
  level?: 1 | 2 | 3;
  // inline blocks
  content?: NoteNode[];
  // quote
  quoteParagraphs?: NoteNode[][];
  // code
  code?: string;
  language?: string | null;
  // block math
  latex?: string;
  // table
  rows?: NoteNode[][][];
  tableWidths?: number[] | null;
  tableBorder?: string | null;
  tableAlign?: TableColumnAlign[] | null;
  // media
  src?: string;
  alt?: string;
  mediaWidth?: number | null;
  mediaItems?: NoteNode[];
  // list
  listKind?: ListKind;
  checked?: boolean;
  start?: number;
  children: RawEntry[];
}

function isTableRow(line: string): boolean {
  const t = line.trim();
  if (!t.includes('|')) return false;
  return /^\|?.+\|.+?\|?$/.test(t) || /^\|.+\|$/.test(t);
}

function isTableSeparator(line: string): boolean {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  if (!t.includes('-')) return false;
  return t.split('|').every((cell) => /^\s*:?-{1,}:?\s*$/.test(cell));
}

/** GFM column alignment from the separator row: `:---` left, `---:` right, `:---:` center. */
function parseTableSeparatorAlign(line: string): TableColumnAlign[] {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return t.split('|').map((cell) => {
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
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (t[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else cur += t[i];
  }
  cells.push(cur.trim());
  return cells;
}

const FENCE_OPEN = /^(`{3,}|~{3,})(.*)$/;
const VIDEO_LINE = /^<video\b[^>]*\bsrc="([^"]+)"[^>]*>\s*<\/video>\s*$/;
const IMAGE_LINE = /^!\[(.*)\]\(([^)\s]+)\)\s*$/;

function parseInlineOrEmpty(text: string): NoteNode[] {
  const nodes = parseInlineNodes(text);
  return nodes.length ? nodes : [];
}

interface PendingState {
  align: Map<number, string>;
  width: Map<number, number>;
  dashed: Map<number, boolean>;
  tableWidths: Map<number, number[]>;
  tableBorder: Map<number, string>;
}

function consumePending(
  state: PendingState,
  depth: number,
): Pick<RawEntry, 'textAlign' | 'mediaWidth' | 'tableWidths' | 'tableBorder'> {
  const textAlign = state.align.get(depth);
  state.align.delete(depth);
  const mediaWidth = state.width.get(depth);
  state.width.delete(depth);
  const tableWidths = state.tableWidths.get(depth);
  state.tableWidths.delete(depth);
  const tableBorder = state.tableBorder.get(depth);
  state.tableBorder.delete(depth);
  return { textAlign, mediaWidth, tableWidths, tableBorder };
}

/**
 * Parse markdown body into Tiptap JSON (doc). Never throws on unknown syntax:
 * unrecognized lines become paragraphs so content is not lost.
 */
export function markdownToDoc(md: string): NoteDoc {
  if (!md.trim()) return { type: 'doc', content: [] };
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const root: RawEntry[] = [];
  const stack: Array<{ entry: RawEntry; depth: number }> = [];
  const pending: PendingState = {
    align: new Map(),
    width: new Map(),
    dashed: new Map(),
    tableWidths: new Map(),
    tableBorder: new Map(),
  };

  const attach = (entry: RawEntry, depth: number) => {
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    if (stack.length) stack[stack.length - 1].entry.children.push(entry);
    else root.push(entry);
    stack.push({ entry, depth });
  };

  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    const normalized = raw.replace(/\t/g, '  ');
    const spaces = normalized.match(/^ */)![0].length;
    const depth = Math.floor(spaces / 2);
    const line = normalized.slice(spaces);
    const trimmed = line.trimEnd();

    if (!trimmed) {
      // Pending one-block markers do not survive a blank line. Dashed lists are
      // closed explicitly so blank lines between items are harmless.
      for (const d of [...pending.align.keys()]) if (d >= depth) pending.align.delete(d);
      for (const d of [...pending.width.keys()]) if (d >= depth) pending.width.delete(d);
      for (const d of [...pending.tableWidths.keys()]) if (d >= depth) pending.tableWidths.delete(d);
      for (const d of [...pending.tableBorder.keys()]) if (d >= depth) pending.tableBorder.delete(d);
      continue;
    }

    // Flowr markers
    const alignMarker = /^<!-- flowr:align=(left|center|right|justify) -->$/.exec(trimmed);
    if (alignMarker) {
      pending.align.set(depth, alignMarker[1]);
      continue;
    }
    const tableWidthsMarker = /^<!-- flowr:table-widths=(\d+(?:,\d+)*) -->$/.exec(trimmed);
    if (tableWidthsMarker) {
      const widths = tableWidthsMarker[1]
        .split(',')
        .map((value) => Math.max(80, Math.min(10000, Math.round(Number(value)))));
      if (widths.length && widths.every((value) => Number.isFinite(value) && value > 0)) {
        pending.tableWidths.set(depth, widths);
      }
      continue;
    }
    const tableBorderMarker = /^<!-- flowr:table-border=(horizontal|none) -->$/.exec(trimmed);
    if (tableBorderMarker) {
      pending.tableBorder.set(depth, tableBorderMarker[1]);
      continue;
    }
    const widthMarker = /^<!-- flowr:media width=([1-4]) -->$/.exec(trimmed);
    if (widthMarker) {
      pending.width.set(depth, Number(widthMarker[1]));
      continue;
    }
    const dashedMarker = /^<!-- flowr:list=dashed -->$/.exec(trimmed);
    if (dashedMarker) {
      pending.dashed.set(depth, true);
      continue;
    }
    const dashedEndMarker = /^<!-- \/flowr:list=dashed -->$/.exec(trimmed);
    if (dashedEndMarker) {
      pending.dashed.delete(depth);
      continue;
    }

    // Block math ($$ ... $$); single-line $$x$$ is accepted too.
    if (trimmed.startsWith('$$')) {
      const afterOpen = trimmed.slice(2);
      let latex = '';
      let j = li;
      if (afterOpen.endsWith('$$') && afterOpen.length >= 2) {
        latex = afterOpen.slice(0, -2);
      } else {
        const latexLines: string[] = [];
        if (afterOpen) latexLines.push(afterOpen);
        let closed = false;
        for (j = li + 1; j < lines.length; j++) {
          const t = lines[j].trim();
          if (t === '$$') {
            closed = true;
            break;
          }
          if (t.endsWith('$$') && t.length >= 2) {
            latexLines.push(t.slice(0, -2));
            closed = true;
            break;
          }
          latexLines.push(lines[j]);
        }
        latex = latexLines.join('\n');
        if (!closed) j = lines.length - 1;
      }
      const attrs = consumePending(pending, depth);
      attach(
        {
          kind: 'mathBlock',
          depth,
          latex,
          textAlign: attrs.textAlign,
          children: [],
        },
        depth,
      );
      li = j;
      continue;
    }

    // Fenced code (preserve content verbatim)
    const fence = FENCE_OPEN.exec(line);
    if (fence && (fence[1][0] === '`' || fence[1][0] === '~')) {
      const fenceChar = fence[1][0];
      const fenceLen = fence[1].length;
      const language = fence[2].trim() || null;
      const code: string[] = [];
      let j = li + 1;
      let closed = false;
      for (; j < lines.length; j++) {
        const candidate = lines[j].trim();
        if (
          candidate.length >= fenceLen &&
          candidate.split('').every((ch) => ch === fenceChar)
        ) {
          closed = true;
          break;
        }
        code.push(lines[j]);
      }
      const attrs = consumePending(pending, depth);
      attach(
        {
          kind: 'codeBlock',
          depth,
          code: code.join('\n'),
          language,
          textAlign: attrs.textAlign,
          children: [],
        },
        depth,
      );
      li = closed ? j : lines.length;
      continue;
    }

    // Media grid wrapper
    const gridOpen = /^<!-- flowr:media-grid(?:\s+width=([1-4]))? -->$/.exec(trimmed);
    if (gridOpen) {
      const gridWidth = gridOpen[1] ? Number(gridOpen[1]) : null;
      const items: NoteNode[] = [];
      let j = li + 1;
      for (; j < lines.length; j++) {
        const innerRaw = lines[j];
        const innerNormalized = innerRaw.replace(/\t/g, '  ');
        const inner = innerNormalized.slice(innerNormalized.match(/^ */)![0].length).trim();
        if (inner === '<!-- /flowr:media-grid -->') break;
        const image = IMAGE_LINE.exec(inner);
        if (image) {
          items.push({
            type: NOTE_NODE.mediaItem,
            attrs: {
              src: image[2],
              kind: 'image',
              caption: unescapeMd(image[1]),
            },
          });
          continue;
        }
        const video = VIDEO_LINE.exec(inner);
        if (video) {
          items.push({
            type: NOTE_NODE.mediaItem,
            attrs: { src: unescapeMd(video[1]), kind: 'video', caption: '' },
          });
        }
      }
      const attrs = consumePending(pending, depth);
      if (items.length) {
        attach(
          {
            kind: 'mediaGrid',
            depth,
            mediaItems: items,
            mediaWidth: gridWidth ?? attrs.mediaWidth ?? null,
            textAlign: attrs.textAlign,
            children: [],
          },
          depth,
        );
      }
      li = j;
      continue;
    }

    // Tables
    if (isTableRow(raw) && !isTableSeparator(raw)) {
      const next = lines[li + 1];
      if (next !== undefined && (isTableSeparator(next) || isTableRow(next))) {
        const rows: NoteNode[][][] = [];
        let tableAlign: TableColumnAlign[] | null = null;
        let j = li;
        while (j < lines.length && isTableRow(lines[j])) {
          if (isTableSeparator(lines[j])) {
            if (!tableAlign) tableAlign = parseTableSeparatorAlign(lines[j]);
          } else {
            rows.push(
              splitTableCells(lines[j]).map((cell) => parseInlineOrEmpty(cell)),
            );
          }
          j++;
        }
        const cols = Math.max(...rows.map((r) => r.length));
        const padded = rows.map((row) => [
          ...row,
          ...Array(cols - row.length).fill([] as NoteNode[]),
        ]);
        if (tableAlign && !tableAlign.some((a) => a !== null)) tableAlign = null;
        if (tableAlign) {
          tableAlign = [
            ...tableAlign.slice(0, cols),
            ...Array(Math.max(0, cols - tableAlign.length)).fill(null),
          ];
        }
        const attrs = consumePending(pending, depth);
        attach(
          {
            kind: 'table',
            depth,
            rows: padded,
            textAlign: attrs.textAlign,
            tableWidths: attrs.tableWidths,
            tableBorder: attrs.tableBorder,
            tableAlign,
            children: [],
          },
          depth,
        );
        li = j - 1;
        continue;
      }
    }

    // Serializer-escaped paragraph: "\# text", "\- text", "\1. text", …
    const escapedStart = /^\\([#>+\-*`[]|\d+\. |!\[)/.exec(line);
    if (escapedStart) {
      attach(
        {
          kind: 'paragraph',
          depth,
          content: parseInlineOrEmpty(line.slice(1)),
          ...consumePending(pending, depth),
          children: [],
        },
        depth,
      );
      continue;
    }

    // Video
    const video = VIDEO_LINE.exec(line);
    if (video) {
      const attrs = consumePending(pending, depth);
      attach(
        {
          kind: 'video',
          depth,
          src: unescapeMd(video[1]),
          mediaWidth: attrs.mediaWidth ?? null,
          textAlign: attrs.textAlign,
          children: [],
        },
        depth,
      );
      continue;
    }

    // Image
    const image = IMAGE_LINE.exec(line);
    if (image) {
      const attrs = consumePending(pending, depth);
      attach(
        {
          kind: 'image',
          depth,
          src: image[2],
          alt: unescapeMd(image[1]),
          mediaWidth: attrs.mediaWidth ?? null,
          textAlign: attrs.textAlign,
          children: [],
        },
        depth,
      );
      continue;
    }

    // Heading (levels 4–6 clamp to subheading like the legacy converter)
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length, 3) as 1 | 2 | 3;
      attach(
        {
          kind: 'heading',
          depth,
          level,
          content: parseInlineOrEmpty(heading[2]),
          ...consumePending(pending, depth),
          children: [],
        },
        depth,
      );
      continue;
    }
    if (/^#{1,6}$/.test(line)) continue;

    // Checklist (bare or with a bullet marker)
    const check = /^(?:[-*+]\s+)?\[([ xX])\]\s+(.+)$/.exec(line);
    if (check) {
      const attrs = consumePending(pending, depth);
      attach(
        {
          kind: 'list',
          depth,
          listKind: 'checklist',
          checked: check[1].toLowerCase() === 'x',
          content: parseInlineOrEmpty(check[2]),
          textAlign: attrs.textAlign,
          children: [],
        },
        depth,
      );
      continue;
    }

    // Bullet / dashed
    const bullet = /^[-*+]\s+(.+)$/.exec(line);
    if (bullet) {
      const isDashed = pending.dashed.get(depth) === true;
      const attrs = consumePending(pending, depth);
      attach(
        {
          kind: 'list',
          depth,
          listKind: isDashed ? 'dashedList' : 'bulletList',
          content: parseInlineOrEmpty(bullet[1]),
          textAlign: attrs.textAlign,
          children: [],
        },
        depth,
      );
      continue;
    }

    // Numbered
    const numbered = /^(\d+)\.\s+(.+)$/.exec(line);
    if (numbered) {
      const attrs = consumePending(pending, depth);
      attach(
        {
          kind: 'list',
          depth,
          listKind: 'numberedList',
          start: Number(numbered[1]),
          content: parseInlineOrEmpty(numbered[2]),
          textAlign: attrs.textAlign,
          children: [],
        },
        depth,
      );
      continue;
    }

    // Blockquote: gather consecutive quote lines at the same indentation
    const quoteMatch = /^> ?(.*)$/.exec(line);
    if (quoteMatch) {
      const padPrefix = ' '.repeat(spaces);
      const paragraphs: NoteNode[][] = [];
      let cur: string[] = [];
      const flushQuote = () => {
        if (cur.length) {
          paragraphs.push(parseInlineOrEmpty(cur.join(' ')));
          cur = [];
        }
      };
      if (quoteMatch[1]) cur.push(quoteMatch[1]);
      let j = li + 1;
      for (; j < lines.length; j++) {
        const nextRaw = lines[j].replace(/\t/g, '  ');
        if (!nextRaw.startsWith(padPrefix)) break;
        const nextLine = nextRaw.slice(spaces);
        const q = /^> ?(.*)$/.exec(nextLine);
        if (!q) break;
        if (!q[1]) flushQuote();
        else cur.push(q[1]);
      }
      flushQuote();
      if (paragraphs.length === 0) paragraphs.push([]);
      attach(
        {
          kind: 'quote',
          depth,
          quoteParagraphs: paragraphs,
          ...consumePending(pending, depth),
          children: [],
        },
        depth,
      );
      li = j - 1;
      continue;
    }

    if (line === '---') {
      attach(
        {
          kind: 'divider',
          depth,
          ...consumePending(pending, depth),
          children: [],
        },
        depth,
      );
      continue;
    }

    // Default paragraph
    attach(
      {
        kind: 'paragraph',
        depth,
        content: parseInlineOrEmpty(line),
        ...consumePending(pending, depth),
        children: [],
      },
      depth,
    );
  }

  return { type: 'doc', content: convertEntries(root) };
}

function withAlign<T extends NoteNode>(node: T, textAlign?: string): T {
  if (textAlign) node.attrs = { ...(node.attrs ?? {}), textAlign };
  return node;
}

function makeParagraph(content?: NoteNode[], textAlign?: string): NoteNode {
  const node: NoteNode = { type: NOTE_NODE.paragraph };
  if (content && content.length) node.content = content;
  return withAlign(node, textAlign);
}

function convertListEntry(entries: RawEntry[], kind: ListKind, first: RawEntry): NoteNode {
  const list = convertListGroup(entries, kind, first);
  return withAlign(list, first.textAlign);
}

function convertListGroup(entries: RawEntry[], kind: ListKind, first: RawEntry): NoteNode {
  const itemType = kind === 'checklist' ? NOTE_NODE.taskItem : NOTE_NODE.listItem;
  const listType =
    kind === 'checklist'
      ? NOTE_NODE.taskList
      : kind === 'dashedList'
        ? NOTE_NODE.dashedList
        : kind === 'numberedList'
          ? NOTE_NODE.orderedList
          : kind;
  const items: NoteNode[] = entries.map((entry) => {
    const paragraph = makeParagraph(entry.content ?? []);
    const children = convertEntries(entry.children);
    const content: NoteNode[] = [paragraph, ...children];
    const item: NoteNode = { type: itemType, content };
    if (kind === 'checklist') item.attrs = { checked: !!entry.checked };
    return item;
  });
  const attrs: Record<string, unknown> = {};
  if (kind === 'numberedList') attrs.start = first.start ?? 1;
  if (first.textAlign) attrs.textAlign = first.textAlign;
  return {
    type: listType,
    ...(Object.keys(attrs).length ? { attrs } : {}),
    content: items,
  };
}

function convertEntry(entry: RawEntry): NoteNode[] {
  switch (entry.kind) {
    case 'paragraph':
      return [makeParagraph(entry.content ?? [], entry.textAlign)];
    case 'heading': {
      const node: NoteNode = {
        type: NOTE_NODE.heading,
        attrs: { level: entry.level ?? 1 },
        content: entry.content ?? [],
      };
      return [withAlign(node, entry.textAlign)];
    }
    case 'quote': {
      const content = (entry.quoteParagraphs ?? [[]]).map((p) => makeParagraph(p));
      content.push(...convertEntries(entry.children));
      return [withAlign({ type: NOTE_NODE.blockquote, content }, entry.textAlign)];
    }
    case 'divider':
      return [withAlign({ type: NOTE_NODE.horizontalRule }, entry.textAlign)];
    case 'codeBlock': {
      const node: NoteNode = {
        type: NOTE_NODE.codeBlock,
        attrs: { language: entry.language ?? null },
      };
      if (entry.code) node.content = [textNode(entry.code, [])];
      return [withAlign(node, entry.textAlign)];
    }
    case 'mathBlock':
      return [
        withAlign(
          { type: NOTE_NODE.blockMath, attrs: { latex: entry.latex ?? '' } },
          entry.textAlign,
        ),
      ];
    case 'table': {
      const rows = entry.rows ?? [];
      const widths = entry.tableWidths ?? null;
      const content: NoteNode[] = rows.map((row, rowIndex) => ({
        type: NOTE_NODE.tableRow,
        content: row.map((cell, colIndex) => {
          const width = widths?.[colIndex];
          return {
            type: rowIndex === 0 ? NOTE_NODE.tableHeader : NOTE_NODE.tableCell,
            ...(typeof width === 'number' && width > 0 ? { attrs: { colwidth: [width] } } : {}),
            content: [makeParagraph(cell)],
          };
        }),
      }));
      return [
        withAlign(
          {
            type: NOTE_NODE.table,
            ...(entry.tableBorder || entry.tableAlign
              ? {
                  attrs: {
                    ...(entry.tableBorder ? { tableBorder: entry.tableBorder } : {}),
                    ...(entry.tableAlign ? { tableAlign: entry.tableAlign } : {}),
                  },
                }
              : {}),
            content,
          },
          entry.textAlign,
        ),
      ];
    }
    case 'image': {
      const attrs: Record<string, unknown> = {
        src: entry.src ?? '',
        alt: entry.alt ?? '',
        title: null,
      };
      if (entry.mediaWidth != null) attrs.mediaWidth = entry.mediaWidth;
      return [withAlign({ type: NOTE_NODE.image, attrs }, entry.textAlign)];
    }
    case 'video': {
      const attrs: Record<string, unknown> = { src: entry.src ?? '' };
      if (entry.mediaWidth != null) attrs.mediaWidth = entry.mediaWidth;
      return [withAlign({ type: NOTE_NODE.video, attrs }, entry.textAlign)];
    }
    case 'mediaGrid': {
      const attrs: Record<string, unknown> = {};
      if (entry.mediaWidth != null) attrs.mediaWidth = entry.mediaWidth;
      return [
        withAlign(
          {
            type: NOTE_NODE.mediaGrid,
            ...(Object.keys(attrs).length ? { attrs } : {}),
            content: entry.mediaItems ?? [],
          },
          entry.textAlign,
        ),
      ];
    }
    case 'list':
      return [convertListEntry([entry], entry.listKind ?? 'bulletList', entry)];
  }
}

function convertEntries(entries: RawEntry[]): NoteNode[] {
  const out: NoteNode[] = [];
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i];
    if (entry.kind === 'list') {
      const kind = entry.listKind ?? 'bulletList';
      const group: RawEntry[] = [];
      let j = i;
      while (
        j < entries.length &&
        entries[j].kind === 'list' &&
        (entries[j].listKind ?? 'bulletList') === kind
      ) {
        group.push(entries[j]);
        j++;
      }
      out.push(convertListEntry(group, kind, entry));
      i = j;
      continue;
    }
    out.push(...convertEntry(entry));
    i++;
  }
  return out;
}

// ───────────────────────────── JSON → markdown: blocks ─────────────────────────────

function escapeBlockStart(line: string): string {
  if (!line) return line;
  if (/^(#{1,6}(\s|$)|[-+*](\s|$)|>|\d+\.\s|---$|```|\[[ xX]\]\s*|!\[)/.test(line)) {
    return `\\${line}`;
  }
  return line;
}

function indentFor(depth: number): string {
  return '  '.repeat(depth);
}

function tableCellMarkdown(cell: NoteNode): string {
  const paragraph = cell.content?.[0];
  const inline = serializeInlineNodes(paragraph?.content ?? []);
  return inline.replace(/\|/g, '\\|');
}

/** Column widths persisted from the first table row's `colwidth` cell attrs. */
function tableWidthsFromNode(node: NoteNode): number[] | null {
  const firstRow = node.content?.[0];
  const cells = firstRow?.content ?? [];
  if (!cells.length) return null;
  const widths = cells.map((cell) => {
    const raw = cell.attrs?.colwidth;
    const value = Array.isArray(raw) ? raw[0] : raw;
    return typeof value === 'number' && Number.isFinite(value) && value > 0
      ? Math.max(80, Math.round(value))
      : null;
  });
  const known = widths.filter((value): value is number => value !== null);
  if (!known.length) return null;
  const fallback = Math.round(known.reduce((sum, value) => sum + value, 0) / known.length) || 160;
  return widths.map((value) => value ?? fallback);
}

function listItemLines(item: NoteNode, kind: ListKind, marker: string, depth: number): string[] {
  const indent = indentFor(depth);
  const content = item.content ?? [];
  const first = content.find((node) => node.type === NOTE_NODE.paragraph);
  const firstIndex = first ? content.indexOf(first) : -1;
  const inline = serializeInlineNodes(first?.content ?? []);
  const lines: string[] = [`${indent}${marker}${inline}`];
  const rest = content.filter((_, idx) => idx !== firstIndex);
  for (const child of rest) {
    if (child.type === NOTE_NODE.paragraph) {
      const childInline = serializeInlineNodes(child.content ?? []);
      if (childInline) lines.push(`${indentFor(depth + 1)}${childInline}`);
      continue;
    }
    lines.push(...serializeBlockNode(child, depth + 1));
  }
  return lines;
}

function serializeList(node: NoteNode, depth: number): string[] {
  const indent = indentFor(depth);
  const lines: string[] = [];
  const align = attrString(node.attrs?.textAlign);

  if (node.type === NOTE_NODE.dashedList) {
    if (align) lines.push(`${indent}<!-- flowr:align=${align} -->`);
    lines.push(`${indent}<!-- flowr:list=dashed -->`);
    for (const item of node.content ?? []) {
      lines.push(...listItemLines(item, 'dashedList', '- ', depth));
    }
    lines.push(`${indent}<!-- /flowr:list=dashed -->`);
    return lines;
  }

  if (align) lines.push(`${indent}<!-- flowr:align=${align} -->`);

  if (node.type === NOTE_NODE.taskList) {
    for (const item of node.content ?? []) {
      const checked = item.attrs?.checked ? 'x' : ' ';
      lines.push(...listItemLines(item, 'checklist', `- [${checked}] `, depth));
    }
    return lines;
  }

  if (node.type === NOTE_NODE.orderedList) {
    const start = typeof node.attrs?.start === 'number' ? (node.attrs.start as number) : 1;
    (node.content ?? []).forEach((item, index) => {
      lines.push(...listItemLines(item, 'numberedList', `${start + index}. `, depth));
    });
    return lines;
  }

  for (const item of node.content ?? []) {
    lines.push(...listItemLines(item, 'bulletList', '- ', depth));
  }
  return lines;
}

function serializeBlockNode(node: NoteNode, depth: number): string[] {
  const indent = indentFor(depth);
  const align = attrString(node.attrs?.textAlign);
  const alignLine = align ? [`${indent}<!-- flowr:align=${align} -->`] : [];

  switch (node.type) {
    case NOTE_NODE.heading: {
      const level =
        typeof node.attrs?.level === 'number'
          ? Math.max(1, Math.min(3, node.attrs.level as number))
          : 1;
      const prefix = '#'.repeat(level);
      return [...alignLine, `${indent}${prefix} ${serializeInlineNodes(node.content ?? [])}`];
    }
    case NOTE_NODE.paragraph: {
      const inline = serializeInlineNodes(node.content ?? []);
      return [...alignLine, `${indent}${escapeBlockStart(inline)}`];
    }
    case NOTE_NODE.codeBlock: {
      const raw = (node.content ?? [])
        .map((c) => (c.type === 'text' ? c.text ?? '' : serializeInlineNodes([c])))
        .join('');
      const lines = raw.split('\n');
      const runs = [...raw.matchAll(/```+/g)].map((m) => m[0].length);
      const fence = '`'.repeat(Math.max(3, ...runs.map((r) => r + 1)));
      const language = attrString(node.attrs?.language);
      return [
        ...alignLine,
        `${indent}${fence}${language}`,
        ...lines.map((ln) => `${indent}${ln}`),
        `${indent}${fence}`,
      ];
    }
    case NOTE_NODE.blockMath: {
      const latex = attrString(node.attrs?.latex);
      const lines = latex ? latex.split('\n') : [];
      return [...alignLine, `${indent}$$`, ...lines.map((ln) => `${indent}${ln}`), `${indent}$$`];
    }
    case NOTE_NODE.blockquote: {
      const lines: string[] = [];
      const blocks = node.content ?? [];
      blocks.forEach((child, idx) => {
        if (idx > 0 && child.type === NOTE_NODE.paragraph) lines.push(`${indent}>`);
        const serialized = serializeBlockNode(child, 0);
        for (const ln of serialized) lines.push(`${indent}>${ln ? ` ${ln}` : ''}`);
      });
      if (lines.length === 0) lines.push(`${indent}>`);
      return [...alignLine, ...lines];
    }
    case NOTE_NODE.horizontalRule:
      return [...alignLine, `${indent}---`];
    case NOTE_NODE.table: {
      const rows = (node.content ?? []).map((row) =>
        (row.content ?? []).map((cell) => tableCellMarkdown(cell)),
      );
      if (!rows.length) return alignLine;
      const cols = Math.max(...rows.map((r) => r.length));
      const padRow = (cells: string[]) => [
        ...cells,
        ...Array(cols - cells.length).fill(''),
      ];
      const rowLine = (cells: string[]) => `${indent}| ${cells.join(' | ')} |`;
      const widths = tableWidthsFromNode(node);
      const widthLine = widths
        ? [`${indent}<!-- flowr:table-widths=${widths.join(',')} -->`]
        : [];
      const borderAttr = attrString(node.attrs?.tableBorder);
      const borderLine =
        borderAttr === 'horizontal' || borderAttr === 'none'
          ? [`${indent}<!-- flowr:table-border=${borderAttr} -->`]
          : [];
      const rawAlign = node.attrs?.tableAlign;
      const tableAlign = Array.isArray(rawAlign) ? rawAlign : null;
      const sepCells = Array.from({ length: cols }, (_, col) => {
        const a = tableAlign?.[col];
        if (a === 'center') return ':---:';
        if (a === 'right') return '---:';
        if (a === 'left') return ':---';
        return '---';
      });
      return [
        ...alignLine,
        ...borderLine,
        ...widthLine,
        rowLine(padRow(rows[0])),
        `${indent}| ${sepCells.join(' | ')} |`,
        ...rows.slice(1).map((row) => rowLine(padRow(row))),
      ];
    }
    case NOTE_NODE.image: {
      const width =
        typeof node.attrs?.mediaWidth === 'number' ? (node.attrs.mediaWidth as number) : null;
      const widthLine = width !== null ? [`${indent}<!-- flowr:media width=${width} -->`] : [];
      const alt = escapeMdText(attrString(node.attrs?.alt));
      const src = attrString(node.attrs?.src);
      return [...alignLine, ...widthLine, `${indent}![${alt}](${src})`];
    }
    case NOTE_NODE.video: {
      const width =
        typeof node.attrs?.mediaWidth === 'number' ? (node.attrs.mediaWidth as number) : null;
      const widthLine = width !== null ? [`${indent}<!-- flowr:media width=${width} -->`] : [];
      const src = attrString(node.attrs?.src);
      return [
        ...alignLine,
        ...widthLine,
        `${indent}<video src="${escHtmlAttr(src)}" controls></video>`,
      ];
    }
    case NOTE_NODE.mediaGrid: {
      const width =
        typeof node.attrs?.mediaWidth === 'number' ? (node.attrs.mediaWidth as number) : null;
      const open = `${indent}<!-- flowr:media-grid${width !== null ? ` width=${width}` : ''} -->`;
      const itemLines: string[] = [];
      for (const item of node.content ?? []) {
        if (item.type !== NOTE_NODE.mediaItem) continue;
        const src = attrString(item.attrs?.src);
        const caption = attrString(item.attrs?.caption);
        const kind = attrString(item.attrs?.kind) || 'image';
        if (!src) continue;
        if (kind === 'video') {
          itemLines.push(`${indent}<video src="${escHtmlAttr(src)}" controls></video>`);
        } else {
          itemLines.push(`${indent}![${escapeMdText(caption)}](${src})`);
        }
      }
      return [...alignLine, open, ...itemLines, `${indent}<!-- /flowr:media-grid -->`];
    }
    case NOTE_NODE.bulletList:
    case NOTE_NODE.dashedList:
    case NOTE_NODE.orderedList:
    case NOTE_NODE.taskList:
      return serializeList(node, depth);
    default: {
      // Unknown/future block: keep its inline/text content readable instead of dropping it.
      const text = serializeInlineNodes(node.content ?? []);
      return text ? [...alignLine, `${indent}${escapeBlockStart(text)}`] : [];
    }
  }
}

/** Tiptap JSON doc → Markdown body (frontmatter is added by the vault repo). */
export function docToMarkdown(doc: NoteDoc): string {
  const blocks: string[] = [];
  for (const node of doc.content ?? []) {
    const lines = serializeBlockNode(node, 0);
    if (lines.length) blocks.push(lines.join('\n'));
  }
  return blocks.join('\n\n');
}
