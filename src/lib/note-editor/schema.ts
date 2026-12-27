import { Extension, Node, mergeAttributes } from '@tiptap/core';
import type { Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Image } from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import { NOTE_NODE } from './types';

const ALIGN_TYPES = [
  NOTE_NODE.heading,
  NOTE_NODE.paragraph,
  NOTE_NODE.bulletList,
  NOTE_NODE.dashedList,
  NOTE_NODE.orderedList,
  NOTE_NODE.taskList,
  NOTE_NODE.blockquote,
  NOTE_NODE.table,
  NOTE_NODE.image,
  NOTE_NODE.video,
  NOTE_NODE.mediaGrid,
  NOTE_NODE.codeBlock,
  NOTE_NODE.blockMath,
];

/** Flowr global attrs: alignment on any block node (not just paragraphs/headings). */
const FlowrAlign = Extension.create({
  name: 'flowrAlign',
  addGlobalAttributes() {
    return [
      {
        types: ALIGN_TYPES,
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-align') ?? null,
            renderHTML: (attributes) =>
              attributes.textAlign ? { 'data-align': attributes.textAlign } : {},
          },
          tableAlign: {
            default: null,
            parseHTML: (element) => {
              const raw = element.getAttribute('data-table-align');
              if (!raw) return null;
              try {
                const parsed = JSON.parse(raw);
                return Array.isArray(parsed) ? parsed : null;
              } catch {
                return null;
              }
            },
            renderHTML: (attributes) =>
              attributes.tableAlign
                ? { 'data-table-align': JSON.stringify(attributes.tableAlign) }
                : {},
          },
        },
      },
    ];
  },
});

/** Dashed list keeps the legacy Flowr list style; hidden behind a custom node so it stays visible in Markdown via a marker. */
const FlowrDashedList = Node.create({
  name: NOTE_NODE.dashedList,
  group: 'block',
  content: 'listItem+',
  defining: true,
  parseHTML() {
    return [{ tag: 'ul[data-flowr-list="dashed"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['ul', mergeAttributes(HTMLAttributes, { 'data-flowr-list': 'dashed' }), 0];
  },
});

const FlowrImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      mediaWidth: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-media-width');
          return raw ? Number(raw) : null;
        },
        renderHTML: (attributes) =>
          attributes.mediaWidth ? { 'data-media-width': String(attributes.mediaWidth) } : {},
      },
    };
  },
});

const FlowrVideo = Node.create({
  name: NOTE_NODE.video,
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element) => element.getAttribute('src'),
        renderHTML: (attributes) => (attributes.src ? { src: attributes.src } : {}),
      },
      mediaWidth: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-media-width');
          return raw ? Number(raw) : null;
        },
        renderHTML: (attributes) =>
          attributes.mediaWidth ? { 'data-media-width': String(attributes.mediaWidth) } : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: 'video[data-flowr-video]' }, { tag: 'video' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['video', mergeAttributes(HTMLAttributes, { 'data-flowr-video': 'true', controls: 'true' })];
  },
});

const FlowrMediaItem = Node.create({
  name: NOTE_NODE.mediaItem,
  atom: true,
  selectable: false,
  draggable: false,
  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-src') ?? element.getAttribute('src'),
        renderHTML: (attributes) => (attributes.src ? { 'data-src': attributes.src } : {}),
      },
      kind: {
        default: 'image',
        parseHTML: (element) => element.getAttribute('data-kind') ?? 'image',
        renderHTML: (attributes) => ({ 'data-kind': attributes.kind ?? 'image' }),
      },
      caption: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-caption') ?? element.getAttribute('alt') ?? '',
        renderHTML: (attributes) => (attributes.caption ? { 'data-caption': attributes.caption } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-flowr-media-item]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-flowr-media-item': 'true' })];
  },
});

const FlowrMediaGrid = Node.create({
  name: NOTE_NODE.mediaGrid,
  group: 'block',
  content: `${NOTE_NODE.mediaItem}+`,
  defining: true,
  addAttributes() {
    return {
      mediaWidth: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-media-width');
          return raw ? Number(raw) : null;
        },
        renderHTML: (attributes) =>
          attributes.mediaWidth ? { 'data-media-width': String(attributes.mediaWidth) } : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-flowr-media-grid]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-flowr-media-grid': 'true' }), 0];
  },
});

/** Inline math node — rendered with KaTeX in Phase 1 (existing dependency; no paid extension). */
const FlowrInlineMath = Node.create({
  name: NOTE_NODE.inlineMath,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-latex') ?? element.textContent ?? '',
        renderHTML: (attributes) => ({ 'data-latex': attributes.latex ?? '' }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-flowr-math="inline"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-flowr-math': 'inline', class: 'flowr-math-inline' })];
  },
});

const FlowrBlockMath = Node.create({
  name: NOTE_NODE.blockMath,
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-latex') ?? element.textContent ?? '',
        renderHTML: (attributes) => ({ 'data-latex': attributes.latex ?? '' }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-flowr-math="block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-flowr-math': 'block', class: 'flowr-math-block' })];
  },
});

/** Inline mention / link pill / entity pill (atomic Flowr reference). */
const FlowrRef = Node.create({
  name: NOTE_NODE.flowrRef,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      kind: {
        default: 'mention',
        parseHTML: (element) => element.getAttribute('data-kind') ?? 'mention',
        renderHTML: (attributes) => ({ 'data-kind': attributes.kind ?? 'mention' }),
      },
      ref: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-ref') ?? element.getAttribute('href') ?? '',
        renderHTML: (attributes) => ({ 'data-ref': attributes.ref ?? '' }),
      },
      label: {
        default: '',
        parseHTML: (element) => element.textContent ?? '',
        renderHTML: (attributes) => ({ 'data-label': attributes.label ?? '' }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-flowr-ref]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-flowr-ref': 'true', class: 'flowr-ref' })];
  },
});

/**
 * All Tiptap extensions the note editor schema needs. The visible editor is
 * Flowr-owned; this is the document model only (also used by codec tests to
 * validate generated JSON against the real ProseMirror schema).
 */
export function noteSchemaExtensions(): Extensions {
  return [
    StarterKit,
    FlowrAlign,
    FlowrDashedList,
    FlowrImage.configure({ inline: false }),
    FlowrVideo,
    FlowrMediaGrid,
    FlowrMediaItem,
    FlowrRef,
    FlowrInlineMath,
    FlowrBlockMath,
    TableKit,
    TaskList,
    TaskItem.configure({ nested: true }),
    TextStyle,
    Color,
    BackgroundColor,
  ];
}
