import type { EditorBlock } from '@/data/store.types';
import type { NoteDoc, NoteNode } from './types';
import { NOTE_NODE } from './types';

/**
 * Best-effort Tiptap doc → legacy EditorBlock[] for previews, search-like
 * surfaces and PDF export during the migration window. The raw Markdown saved
 * by the solid-page editor remains the source of truth; this is derived data
 * and intentionally lossy for Flowr-only details.
 */

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const attr = (v: unknown) => (typeof v === 'string' ? v : '');
const escAttr = (s: string) =>
  esc(s).replace(/"/g, '&quot;');

let seq = 0;
const block = (b: Omit<EditorBlock, 'id'>): EditorBlock => ({
  id: `lb_${Date.now().toString(36)}_${(seq++).toString(36)}`,
  ...b,
});

// Kind icons for reference pills, mirroring the editor's FlowrRefView (lucide
// ExternalLink for link pills, FileText for mentions/entity pills) so exported PDFs
// keep the same chip look as the note editor.
const PILL_ICON_BASE =
  'class="flowr-pill-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const PILL_ICON_LINK = `<svg ${PILL_ICON_BASE}><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`;
const PILL_ICON_ENTITY = `<svg ${PILL_ICON_BASE}><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>`;

function anchorAttrs(node: NoteNode): string {
  const kind = attr(node.attrs?.kind) || 'mention';
  const ref = attr(node.attrs?.ref);
  const label = esc(attr(node.attrs?.label));
  if (kind === 'mention') {
    return `<a href="#" data-mention-ref="${escAttr(ref)}" data-mention="1" class="entity-pill" contenteditable="false">${PILL_ICON_ENTITY}${label}</a>`;
  }
  if (kind === 'link' && /^https?:\/\//i.test(ref)) {
    return `<a href="${escAttr(ref)}" class="inline-link-btn" data-url="${escAttr(ref)}" data-label="${esc(attr(node.attrs?.label))}" contenteditable="false">${PILL_ICON_LINK}<span>${label}</span></a>`;
  }
  return `<a href="${escAttr(ref)}" data-type="entity-link" data-id="${escAttr(ref)}" class="entity-pill">${PILL_ICON_ENTITY}${label}</a>`;
}

/**
 * Math is emitted as a data-carrying placeholder holding the raw TeX; the PDF export
 * pipeline (blocksToExportHtml) swaps it for real KaTeX markup, while other derived
 * surfaces (HTML export, previews) keep readable TeX instead of broken KaTeX HTML.
 */
function mathSpan(latex: string, display: boolean): string {
  const text = display ? `$$${latex}$$` : `$${latex}$`;
  return `<span class="flowr-export-math" data-math="${display ? 'block' : 'inline'}" data-latex="${escAttr(latex)}">${esc(text)}</span>`;
}

function wrapMarks(content: string, marks: NoteNode['marks']): string {
  let out = content;
  for (const m of marks ?? []) {
    if (m.type === 'bold') out = `<strong>${out}</strong>`;
    else if (m.type === 'italic') out = `<em>${out}</em>`;
    else if (m.type === 'underline') out = `<u>${out}</u>`;
    else if (m.type === 'strike') out = `<s>${out}</s>`;
    else if (m.type === 'code') out = `<code>${out}</code>`;
    else if (m.type === 'link') {
      const href = attr(m.attrs?.href);
      out = `<a href="${escAttr(href)}" target="_blank" rel="noopener noreferrer">${out}</a>`;
    } else if (m.type === 'textStyle') {
      const styles: string[] = [];
      const color = attr(m.attrs?.color);
      const bg = attr(m.attrs?.backgroundColor);
      if (color) styles.push(`color:${color}`);
      if (bg) styles.push(`background-color:${bg}`);
      if (styles.length) out = `<span style="${escAttr(styles.join(';'))}">${out}</span>`;
    }
  }
  return out;
}

export function inlineNodesToHtml(nodes: NoteNode[] = []): string {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'text') {
      out += wrapMarks(esc(node.text ?? ''), node.marks);
    } else if (node.type === NOTE_NODE.hardBreak) {
      out += '<br>';
    } else if (node.type === NOTE_NODE.flowrRef) {
      out += anchorAttrs(node);
    } else if (node.type === NOTE_NODE.inlineMath) {
      out += mathSpan(attr(node.attrs?.latex), false);
    } else {
      out += inlineNodesToHtml(node.content);
    }
  }
  return out;
}

function childrenToText(nodes: NoteNode[] = []): string {
  return nodes
    .map((n) => (n.type === 'text' ? n.text ?? '' : childrenToText(n.content)))
    .join('');
}

function withAlign(block: EditorBlock, node: NoteNode): EditorBlock {
  const align = attr(node.attrs?.textAlign) as EditorBlock['align'];
  if (align && ['left', 'center', 'right', 'justify'].includes(align)) block.align = align;
  else block.align = 'left';
  return block;
}

function listKindOf(node: NoteNode): 'bulletList' | 'dashedList' | 'numberedList' | 'checklist' {
  if (node.type === NOTE_NODE.dashedList) return 'dashedList';
  if (node.type === NOTE_NODE.orderedList) return 'numberedList';
  if (node.type === NOTE_NODE.taskList) return 'checklist';
  return 'bulletList';
}

function convertListItem(
  item: NoteNode,
  kind: 'bulletList' | 'dashedList' | 'numberedList' | 'checklist',
): EditorBlock {
  const content = item.content ?? [];
  const firstParagraph = content.find((n) => n.type === NOTE_NODE.paragraph);
  const firstIdx = firstParagraph ? content.indexOf(firstParagraph) : -1;
  const childrenBlocks = content.flatMap((child, idx) =>
    idx === firstIdx ? [] : blockNodesToLegacy([child]),
  );
  const b = block({
    type: kind,
    content: inlineNodesToHtml(firstParagraph?.content ?? []),
    checked: kind === 'checklist' ? Boolean(item.attrs?.checked) : undefined,
    children: childrenBlocks.length ? childrenBlocks : undefined,
  });
  return b;
}

function listToLegacy(node: NoteNode): EditorBlock[] {
  const kind = listKindOf(node);
  return (node.content ?? []).map((item) => withAlign(convertListItem(item, kind), node));
}

function blockNodeToLegacy(node: NoteNode): EditorBlock[] {
  switch (node.type) {
    case NOTE_NODE.heading: {
      const level = typeof node.attrs?.level === 'number' ? node.attrs.level : 1;
      const style = level <= 1 ? 'title' : level === 2 ? 'heading' : 'subheading';
      return [
        withAlign(
          block({
            type: 'text',
            style,
            content: inlineNodesToHtml(node.content ?? []),
          }),
          node,
        ),
      ];
    }
    case NOTE_NODE.paragraph:
      return [
        withAlign(
          block({
            type: 'text',
            style: 'body',
            content: inlineNodesToHtml(node.content ?? []),
          }),
          node,
        ),
      ];
    case NOTE_NODE.blockquote: {
      const paragraphs = (node.content ?? []).filter((n) => n.type === NOTE_NODE.paragraph);
      if (paragraphs.length) {
        return paragraphs.map((p) =>
          withAlign(
            block({ type: 'quote', content: inlineNodesToHtml(p.content ?? []) }),
            node,
          ),
        );
      }
      return [
        withAlign(
          block({
            type: 'quote',
            content: (node.content ?? []).map((n) => childrenToText([n])).join('\n'),
          }),
          node,
        ),
      ];
    }
    case NOTE_NODE.horizontalRule:
      return [withAlign(block({ type: 'divider', content: '' }), node)];
    case NOTE_NODE.codeBlock:
      return [
        withAlign(
          block({
            type: 'text',
            style: 'mono',
            content: childrenToText(node.content ?? []),
          }),
          node,
        ),
      ];
    case NOTE_NODE.blockMath:
      return [
        withAlign(
          block({
            type: 'text',
            style: 'body',
            content: mathSpan(attr(node.attrs?.latex), true),
          }),
          node,
        ),
      ];
    case NOTE_NODE.bulletList:
    case NOTE_NODE.dashedList:
    case NOTE_NODE.orderedList:
    case NOTE_NODE.taskList:
      return listToLegacy(node);
    case NOTE_NODE.table: {
      const tableData = (node.content ?? []).map((row) =>
        (row.content ?? []).map((cell) => {
          const p = (cell.content ?? []).find((n) => n.type === NOTE_NODE.paragraph);
          return inlineNodesToHtml(p?.content ?? []);
        }),
      );
      const rawAlign = node.attrs?.tableAlign;
      const tableAlign = Array.isArray(rawAlign)
        ? rawAlign.map((value) =>
            value === 'left' || value === 'center' || value === 'right' ? value : null,
          )
        : undefined;
      const border = attr(node.attrs?.tableBorder);
      return [
        withAlign(
          block({
            type: 'table',
            content: '',
            tableData: tableData.length ? tableData : [['', '']],
            ...(tableAlign && tableAlign.some((a) => a) ? { tableAlign } : {}),
            ...(border === 'horizontal' || border === 'none' ? { tableBorder: border } : {}),
          }),
          node,
        ),
      ];
    }
    case NOTE_NODE.image: {
      const mediaWidth = node.attrs?.mediaWidth;
      return [
        withAlign(
          block({
            type: 'image',
            content: '',
            mediaUrl: attr(node.attrs?.src),
            mediaType: 'image',
            mediaCaption: attr(node.attrs?.alt),
            mediaWidth:
              typeof mediaWidth === 'number' ? (mediaWidth as 1 | 2 | 3 | 4) : undefined,
          }),
          node,
        ),
      ];
    }
    case NOTE_NODE.video: {
      const mediaWidth = node.attrs?.mediaWidth;
      return [
        withAlign(
          block({
            type: 'video',
            content: '',
            mediaUrl: attr(node.attrs?.src),
            mediaType: 'video',
            mediaWidth:
              typeof mediaWidth === 'number' ? (mediaWidth as 1 | 2 | 3 | 4) : 4,
          }),
          node,
        ),
      ];
    }
    case NOTE_NODE.mediaGrid: {
      const items = (node.content ?? [])
        .filter((n) => n.type === NOTE_NODE.mediaItem)
        .map((item) => ({
          mediaUrl: attr(item.attrs?.src),
          mediaType: (attr(item.attrs?.kind) === 'video' ? 'video' : 'image') as
            | 'video'
            | 'image',
          mediaCaption: attr(item.attrs?.caption),
        }))
        .filter((it) => it.mediaUrl);
      if (!items.length) return [];
      const first = items[0];
      const mediaWidth = node.attrs?.mediaWidth;
      return [
        withAlign(
          block({
            type: 'image',
            content: '',
            mediaUrl: items.length === 1 ? first.mediaUrl : undefined,
            mediaType: 'image',
            mediaItems: items.length > 1 ? items : undefined,
            mediaWidth:
              typeof mediaWidth === 'number' ? (mediaWidth as 1 | 2 | 3 | 4) : 4,
          }),
          node,
        ),
      ];
    }
    default: {
      const text = inlineNodesToHtml(node.content ?? []);
      return text ? [block({ type: 'text', style: 'body', content: text })] : [];
    }
  }
}

export function blockNodesToLegacy(nodes: NoteNode[] = []): EditorBlock[] {
  return nodes.flatMap((node) => blockNodeToLegacy(node));
}

/** Convert a Tiptap doc to legacy EditorBlock[] (derived only; never saved as truth). */
export function docToEditorBlocks(doc: NoteDoc): EditorBlock[] {
  return blockNodesToLegacy(doc.content ?? []);
}
