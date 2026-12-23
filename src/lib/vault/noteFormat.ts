import { parseHTML } from 'linkedom';
import type { BlockStyle, EditorBlock } from '@/data/store.types';

/**
 * The single note ↔ markdown converter for the vault (docs/vault-format.md §17.3).
 *
 * Content of every block is inline HTML (what the editor renders): <strong>,
 * <em>, <code>, <br>, <a>. Markdown is the on-disk form; block ids are internal
 * to a session and regenerated on load.
 *
 * Canonical inline HTML the parser emits (and the serializer understands):
 *   <strong>…</strong>  <em>…</em>  <code>…</code>  <br>
 *   <a href="URL" target="_blank" rel="noopener noreferrer">label</a>
 *   <a href="#" data-mention-ref="flowr:type:id" data-mention="1" class="entity-pill" contenteditable="false">Title</a>
 *   <a href="URL" class="inline-link-btn" data-url="URL" data-label="Label" contenteditable="false"><span>Label</span></a>
 *   <a href="id" data-type="entity-link" data-id="id" class="entity-pill">Label</a>
 */

let idSeq = 0;
function blockId(): string {
  return `e${Date.now().toString(36)}_${(idSeq++).toString(36)}`;
}

// ───────────────────────────── inline: HTML → markdown ─────────────────────────────

const escHtmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escHtmlAttr = (s: string) => escHtmlText(s).replace(/"/g, '&quot;');
const escapeMdText = (s: string) => s.replace(/[\\*_`[\]]/g, '\\$&').replace(/\s*\n\s*/g, ' ');
const unescapeMd = (s: string) => s.replace(/\\(.)/g, '$1');

interface DomNode {
  nodeType: number;
  textContent: string | null;
  childNodes: ArrayLike<DomNode>;
}
interface DomElement extends DomNode {
  tagName: string;
  getAttribute(name: string): string | null;
}

function parseFragment(html: string) {
  // linkedom parses into a detached, script-less document on the server — this is
  // a read/convert step (no browser execution, output is re-serialized to
  // markdown/plain text), and the HTML is Flowr's own block content.
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  document.body.innerHTML = html;
  return document.body as unknown as DomNode;
}

function inlineToMd(html: string): string {
  if (!html) return '';
  return childrenToMd(parseFragment(html));
}

/** plain text (entities decoded, icons skipped) for pill labels and plain-text output */
function plainText(node: DomNode): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1) return '';
  const el = node as DomElement;
  if (el.getAttribute('data-mention-icon') !== null) return '';
  let out = '';
  for (const child of Array.from(node.childNodes)) out += plainText(child);
  return out;
}

function childrenToMd(node: DomNode, skipIcons = false): string {
  let out = '';
  for (const child of Array.from(node.childNodes)) {
    if (skipIcons && child.nodeType === 1 && (child as DomElement).getAttribute('data-mention-icon') !== null) {
      continue;
    }
    out += nodeToMd(child);
  }
  return out;
}

function nodeToMd(node: DomNode): string {
  if (node.nodeType === 3) return escapeMdText(node.textContent ?? '');
  if (node.nodeType !== 1) return '';
  const el = node as DomElement;
  switch (el.tagName.toLowerCase()) {
    case 'strong':
    case 'b':
      return `**${childrenToMd(el)}**`;
    case 'em':
    case 'i':
      return `*${childrenToMd(el)}*`;
    case 'code':
      return '`' + (el.textContent ?? '') + '`';
    case 'br':
      return '<br>';
    case 'a':
      return anchorToMd(el);
    default:
      // <u>, <s>, colour spans, wrapper tags: cosmetic only, keep the text
      return childrenToMd(el);
  }
}

function anchorToMd(el: DomElement): string {
  const href = el.getAttribute('href') ?? '';
  const mentionRef = el.getAttribute('data-mention-ref') || (href.startsWith('flowr:') ? href : '');
  const cls = (el.getAttribute('class') ?? '').split(/\s+/);
  if (mentionRef) {
    return `[@${escapeMdText(plainText(el).trim())}](${mentionRef})`;
  }
  if (cls.includes('inline-link-btn')) {
    const label = el.getAttribute('data-label') ?? plainText(el).trim();
    const url = el.getAttribute('data-url') || href;
    return `[pill:${escapeMdText(label)}](${url})`;
  }
  if (cls.includes('entity-pill')) {
    return `[pill:${escapeMdText(plainText(el).trim())}](${href || el.getAttribute('data-id') || ''})`;
  }
  return `[${childrenToMd(el, true)}](${href})`;
}

// ───────────────────────────── inline: markdown → HTML ─────────────────────────────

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

function matchLinkAt(s: string, i: number): { label: string; url: string; end: number } | null {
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
  let parens = 0;
  for (; k < s.length; k++) {
    if (s[k] === '\\') {
      k++;
      continue;
    }
    if (s[k] === '(') parens++;
    else if (s[k] === ')' && parens-- === 0) break;
  }
  if (k >= s.length) return null;
  return { label: s.slice(i + 1, j), url: unescapeMd(s.slice(j + 2, k)), end: k + 1 };
}

function renderLink(labelMd: string, url: string): string {
  if (url.startsWith('flowr:')) {
    const title = unescapeMd(labelMd).replace(/^@/, '');
    return `<a href="#" data-mention-ref="${escHtmlAttr(url)}" data-mention="1" class="entity-pill" contenteditable="false">${escHtmlText(title)}</a>`;
  }
  if (labelMd.startsWith('pill:')) {
    const label = unescapeMd(labelMd.slice(5));
    if (/^https?:\/\//i.test(url)) {
      return `<a href="${escHtmlAttr(url)}" class="inline-link-btn" data-url="${escHtmlAttr(url)}" data-label="${escHtmlAttr(label)}" contenteditable="false"><span>${escHtmlText(label)}</span></a>`;
    }
    return `<a href="${escHtmlAttr(url)}" data-type="entity-link" data-id="${escHtmlAttr(url)}" class="entity-pill">${escHtmlText(label)}</a>`;
  }
  return `<a href="${escHtmlAttr(url)}" target="_blank" rel="noopener noreferrer">${parseInline(labelMd)}</a>`;
}

function parseInline(s: string): string {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length) {
      out += escHtmlText(s[i + 1]);
      i += 2;
      continue;
    }
    if (c === '`') {
      const end = findUnescaped(s, '`', i + 1);
      if (end > -1) {
        out += `<code>${escHtmlText(s.slice(i + 1, end))}</code>`;
        i = end + 1;
        continue;
      }
    }
    // CommonMark-ish emphasis: the opener must not be followed by whitespace and
    // the closer must not be preceded by whitespace, so "a * lone star" and "2 ** 3"
    // stay literal.
    if (c === '*' && s[i + 1] === '*') {
      const nextOk = s[i + 2] !== undefined && !/\s/.test(s[i + 2]);
      let end = findUnescaped(s, '**', i + 2);
      while (end > -1 && /\s/.test(s[end - 1] ?? '')) end = findUnescaped(s, '**', end + 1);
      if (end > -1 && nextOk) {
        out += `<strong>${parseInline(s.slice(i + 2, end))}</strong>`;
        i = end + 2;
        continue;
      }
    }
    if (c === '*' || c === '_') {
      const prev = i > 0 ? s[i - 1] : '';
      const next = s[i + 1] ?? '';
      if (next && !/\s/.test(next) && next !== c && !/\w/.test(prev)) {
        const findClose = (from: number) =>
          c === '_' ? findUnderscoreClose(s, from) : findUnescaped(s, '*', from);
        let end = findClose(i + 1);
        while (end > -1 && /\s/.test(s[end - 1] ?? '')) end = findClose(end + 1);
        if (end > -1) {
          out += `<em>${parseInline(s.slice(i + 1, end))}</em>`;
          i = end + 1;
          continue;
        }
      }
    }
    if (c === '<') {
      const br = /^<br\s*\/?>/i.exec(s.slice(i));
      if (br) {
        out += '<br>';
        i += br[0].length;
        continue;
      }
    }
    if (c === '[') {
      const link = matchLinkAt(s, i);
      if (link) {
        out += renderLink(link.label, link.url);
        i = link.end;
        continue;
      }
    }
    if ((c === 'h' || c === 'H') && /^https?:\/\//i.test(s.slice(i)) && (i === 0 || /[\s([]/.test(s[i - 1]))) {
      const m = /^https?:\/\/[^\s<>"')]+/.exec(s.slice(i));
      if (m) {
        const url = m[0].replace(/[.,;:!?]+$/, '');
        out += `<a href="${escHtmlAttr(url)}" target="_blank" rel="noopener noreferrer">${escHtmlText(url)}</a>`;
        i += url.length;
        continue;
      }
    }
    out += escHtmlText(c);
    i++;
  }
  return out;
}

/** markdown inline text → the canonical inline HTML stored in block.content */
export function inlineMarkdownToHtml(md: string): string {
  return parseInline(md);
}

// ───────────────────────────── blocks → markdown ─────────────────────────────

const LIST_TYPES = new Set<EditorBlock['type']>(['bulletList', 'dashedList', 'numberedList', 'checklist']);

function escapeBlockStart(line: string): string {
  if (!line) return line;
  // inline escaping already protects \ * _ ` [ ] — only line-start block markers are left
  if (/^(#{1,6}(\s|$)|[-+*](\s|$)|>|\d+\.\s|---$|```|\[[ xX]\]\s*|!\[)/.test(line)) {
    return `\\${line}`;
  }
  return line;
}

function tableToLines(b: EditorBlock, indent: string): string[] {
  const data = b.tableData ?? [];
  if (!data.length) return [];
  const cols = Math.max(...data.map((r) => r.length));
  const row = (cells: string[]) => {
    const out = [...cells];
    while (out.length < cols) out.push('');
    return `${indent}| ${out.map((c) => inlineToMd(c).replace(/\|/g, '\\|')).join(' | ')} |`;
  };
  return [row(data[0]), `${indent}|${' --- |'.repeat(cols)}`, ...data.slice(1).map(row)];
}

function serializeBlocks(blocks: EditorBlock[], depth: number): string[] {
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  let num = 0;

  for (const b of blocks) {
    num = b.type === 'numberedList' ? num + 1 : 0;
    const content = inlineToMd(b.content);

    switch (b.type) {
      case 'text': {
        const style: BlockStyle | undefined = b.style;
        if (style === 'mono') {
          lines.push(`${indent}\`\`\``);
          for (const codeLine of b.content.split('\n')) lines.push(`${indent}${codeLine}`);
          lines.push(`${indent}\`\`\``);
        } else if (style === 'title') lines.push(`${indent}# ${content}`);
        else if (style === 'heading') lines.push(`${indent}## ${content}`);
        else if (style === 'subheading') lines.push(`${indent}### ${content}`);
        else lines.push(`${indent}${escapeBlockStart(content)}`);
        break;
      }
      case 'quote':
        lines.push(`${indent}> ${content}`);
        break;
      case 'divider':
        lines.push(`${indent}---`);
        break;
      case 'table':
        lines.push(...tableToLines(b, indent));
        break;
      case 'bulletList':
      case 'dashedList':
        lines.push(`${indent}- ${content}`);
        break;
      case 'numberedList':
        lines.push(`${indent}${num}. ${content}`);
        break;
      case 'checklist':
        lines.push(`${indent}- [${b.checked ? 'x' : ' '}] ${content}`);
        break;
      case 'image': {
        const items = b.mediaItems && b.mediaItems.length > 1 ? b.mediaItems : [{ mediaUrl: b.mediaUrl, mediaCaption: b.mediaCaption }];
        for (const it of items) {
          if (!it.mediaUrl) continue;
          lines.push(`${indent}![${escapeMdText(it.mediaCaption ?? '')}](${it.mediaUrl})`);
        }
        break;
      }
      case 'video':
        if (b.mediaUrl) lines.push(`${indent}<video src="${escHtmlAttr(b.mediaUrl)}" controls></video>`);
        break;
      case 'link':
        if (b.linkUrl) lines.push(`${indent}[${escapeMdText(b.content || b.linkUrl)}](${b.linkUrl})`);
        break;
      default:
        if (content) lines.push(`${indent}${escapeBlockStart(content)}`);
    }

    if (b.children && b.children.length) lines.push(...serializeBlocks(b.children, depth + 1));
  }
  return lines;
}

export function blocksToMarkdown(blocks: EditorBlock[]): string {
  return blocks.length ? serializeBlocks(blocks, 0).join('\n') : '';
}

// ───────────────────────────── markdown → blocks ─────────────────────────────

function isTableRow(line: string): boolean {
  const t = line.trim();
  if (!t.includes('|')) return false;
  // a paragraph that merely ends with a pipe has nothing after it
  return /^\|?.+\|.+\|?$/.test(t) || /^\|.+\|$/.test(t);
}

function isTableSeparator(line: string): boolean {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  if (!t.includes('-')) return false;
  return t.split('|').every((cell) => /^\s*:?-{1,}:?\s*$/.test(cell));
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

type LineKind =
  | { kind: 'blank' }
  | { kind: 'divider' }
  | { kind: 'fence' }
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'checklist'; checked: boolean; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'numbered'; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'image'; caption: string; url: string }
  | { kind: 'video'; url: string }
  | { kind: 'text'; text: string };

function classifyLine(line: string): LineKind {
  if (line.trim() === '') return { kind: 'blank' };
  if (line === '---') return { kind: 'divider' };
  if (line.startsWith('```')) return { kind: 'fence' };
  // serializer-escaped paragraph: "\# text", "\- text", "\1. text", …
  if (/^\\([#>\-+*`\[]|\d+\. |!\[)/.test(line)) return { kind: 'text', text: line.slice(1) };

  const video = /^<video\b[^>]*\bsrc="([^"]+)"[^>]*>\s*<\/video>\s*$/.exec(line);
  if (video) return { kind: 'video', url: video[1] };

  const image = /^!\[(.*)\]\(([^)\s]+)\)\s*$/.exec(line);
  if (image) return { kind: 'image', caption: unescapeMd(image[1]), url: image[2] };

  const h = /^(#{1,6}) (.+)$/.exec(line);
  if (h) return { kind: 'heading', level: Math.min(h[1].length, 3) as 1 | 2 | 3, text: h[2] };
  if (/^#{1,6}$/.test(line)) return { kind: 'blank' };

  const check = /^(?:[-*+]\s+)?\[([ xX])\]\s+(.+)$/.exec(line);
  if (check) return { kind: 'checklist', checked: check[1].toLowerCase() === 'x', text: check[2] };

  const bullet = /^[-*+] (.+)$/.exec(line);
  if (bullet) return { kind: 'bullet', text: bullet[1] };

  const numbered = /^\d+\. (.+)$/.exec(line);
  if (numbered) return { kind: 'numbered', text: numbered[1] };

  const quote = /^> (.*)$/.exec(line);
  if (quote) return { kind: 'quote', text: quote[1] };

  return { kind: 'text', text: line };
}

export function markdownToBlocks(md: string): EditorBlock[] {
  if (!md.trim()) return [];
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const root: EditorBlock[] = [];
  const stack: Array<{ block: EditorBlock; depth: number }> = [];

  const attach = (block: EditorBlock, depth: number) => {
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    if (stack.length === 0) root.push(block);
    else {
      const parent = stack[stack.length - 1].block;
      (parent.children ??= []).push(block);
    }
    stack.push({ block, depth });
  };

  const textBlock = (text: string, style: BlockStyle): EditorBlock => ({
    id: blockId(),
    type: 'text',
    content: parseInline(text),
    style,
  });

  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    const flowrMarker = raw.trim();
    if (/^<!--\s*\/?flowr:/.test(flowrMarker) && flowrMarker.endsWith('-->')) continue;

    // fenced code
    if (raw.trimStart().startsWith('```')) {
      const depth = Math.floor(raw.match(/^ */)![0].length / 2);
      const code: string[] = [];
      let j = li + 1;
      for (; j < lines.length; j++) {
        if (lines[j].trim() === '```') break;
        code.push(lines[j]);
      }
      attach({ id: blockId(), type: 'text', content: code.join('\n'), style: 'mono' }, depth);
      li = j;
      continue;
    }

    // tables: a row followed by a separator or another row
    if (isTableRow(raw) && !isTableSeparator(raw)) {
      const next = lines[li + 1];
      if (next !== undefined && (isTableSeparator(next) || isTableRow(next))) {
        const rows: string[][] = [];
        let j = li;
        while (j < lines.length && isTableRow(lines[j])) {
          if (!isTableSeparator(lines[j])) rows.push(splitTableCells(lines[j]).map(parseInline));
          j++;
        }
        const cols = Math.max(...rows.map((r) => r.length));
        const tableData = rows.map((r) => [...r, ...Array(cols - r.length).fill('')]);
        const depth = Math.floor(raw.match(/^ */)![0].length / 2);
        attach({ id: blockId(), type: 'table', content: '', tableData }, depth);
        li = j - 1;
        continue;
      }
    }

    const normalized = raw.replace(/\t/g, '  ');
    const spaces = normalized.match(/^ */)![0].length;
    const depth = Math.floor(spaces / 2);
    const kind = classifyLine(normalized.slice(spaces));
    if (kind.kind === 'blank') continue;

    switch (kind.kind) {
      case 'divider':
        attach({ id: blockId(), type: 'divider', content: '' }, depth);
        break;
      case 'heading':
        attach(textBlock(kind.text, kind.level === 1 ? 'title' : kind.level === 2 ? 'heading' : 'subheading'), depth);
        break;
      case 'checklist':
        attach({ id: blockId(), type: 'checklist', content: parseInline(kind.text), checked: kind.checked }, depth);
        break;
      case 'bullet':
        attach({ id: blockId(), type: 'bulletList', content: parseInline(kind.text) }, depth);
        break;
      case 'numbered':
        attach({ id: blockId(), type: 'numberedList', content: parseInline(kind.text) }, depth);
        break;
      case 'quote':
        attach({ id: blockId(), type: 'quote', content: parseInline(kind.text) }, depth);
        break;
      case 'image':
        attach({ id: blockId(), type: 'image', content: '', mediaUrl: kind.url, mediaCaption: kind.caption, mediaType: 'image' }, depth);
        break;
      case 'video':
        attach({ id: blockId(), type: 'video', content: '', mediaUrl: kind.url, mediaType: 'video' }, depth);
        break;
      case 'text':
        attach(textBlock(kind.text, 'body'), depth);
        break;
    }
  }
  return root;
}

// ───────────────────────────── plain text ─────────────────────────────

function htmlToPlain(html: string): string {
  if (!html) return '';
  return plainText(parseFragment(html));
}

/** Readable text of a note — for prompt context and chat tool results. */
export function blocksToPlainText(blocks: EditorBlock[]): string {
  const lines: string[] = [];
  const walk = (items: EditorBlock[], depth: number) => {
    const pad = '  '.repeat(depth);
    for (const b of items) {
      const text = htmlToPlain(b.content);
      switch (b.type) {
        case 'text':
          if (b.style === 'mono') lines.push(b.content);
          else lines.push(pad + text);
          break;
        case 'quote':
          lines.push(`${pad}> ${text}`);
          break;
        case 'divider':
          lines.push(`${pad}---`);
          break;
        case 'bulletList':
        case 'dashedList':
          lines.push(`${pad}- ${text}`);
          break;
        case 'numberedList':
          lines.push(`${pad}- ${text}`);
          break;
        case 'checklist':
          lines.push(`${pad}[${b.checked ? 'x' : ' '}] ${text}`);
          break;
        case 'table':
          for (const row of b.tableData ?? []) lines.push(row.map(htmlToPlain).join(' | '));
          break;
        case 'image':
          lines.push(`[image${b.mediaCaption ? `: ${b.mediaCaption}` : ''}]`);
          break;
        case 'video':
          lines.push('[video]');
          break;
        default:
          if (text) lines.push(pad + text);
      }
      if (b.children?.length) walk(b.children, depth + 1);
    }
  };
  walk(blocks, 0);
  return lines.join('\n');
}

export { LIST_TYPES };
