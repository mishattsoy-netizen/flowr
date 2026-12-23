"use client";

import { Extension, Node, mergeAttributes } from '@tiptap/core';
import type { Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Heading from '@tiptap/extension-heading';
import HorizontalRule from '@tiptap/extension-horizontal-rule';
import { Image } from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  BlockMathView,
  DividerView,
  FlowrRefView,
  HeadingView,
  ImageView,
  InlineMathView,
  MediaGridView,
  MediaItemView,
  VideoView,
} from './NodeViews';

const ALIGN_TYPES = [
  'heading',
  'paragraph',
  'bulletList',
  'dashedList',
  'orderedList',
  'taskList',
  'blockquote',
  'table',
  'image',
  'video',
  'mediaGrid',
  'codeBlock',
  'blockMath',
];

const FlowrTableStyle = Extension.create({
  name: 'flowrTableStyle',
  addGlobalAttributes() {
    return [
      {
        types: ['table'],
        attributes: {
          tableBorder: {
            default: null,
            parseHTML: (element: HTMLElement) => element.getAttribute('data-table-border') ?? null,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.tableBorder ? { 'data-table-border': attributes.tableBorder } : {},
          },
        },
      },
    ];
  },
});

const FlowrAlign = Extension.create({
  name: 'flowrAlign',
  addGlobalAttributes() {
    return [
      {
        types: ALIGN_TYPES,
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element: HTMLElement) => element.getAttribute('data-align') ?? null,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.textAlign ? { 'data-align': attributes.textAlign } : {},
          },
        },
      },
    ];
  },
});

const COLLAPSE_KEY = new PluginKey('flowrHeadingCollapse');

function buildCollapseDecorations(doc: ProseMirrorNode): DecorationSet {
  const decos: Decoration[] = [];
  let hiddenLevel: number | null = null;
  doc.forEach((node, offset) => {
    const isHeading = node.type.name === 'heading';
    const level = isHeading ? Number(node.attrs.level) || 1 : null;
    if (hiddenLevel !== null) {
      if (level !== null && level <= hiddenLevel) {
        hiddenLevel = node.attrs.collapsed ? level : null;
      } else {
        decos.push(
          Decoration.node(offset, offset + node.nodeSize, {
            class: 'flowr-collapsed-block',
          }),
        );
        return;
      }
    }
    if (isHeading && node.attrs.collapsed) hiddenLevel = level;
  });
  return DecorationSet.create(doc, decos);
}

const FlowrHeading = Heading.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      collapsed: {
        default: false,
        parseHTML: () => false,
        renderHTML: () => ({}),
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(HeadingView);
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: COLLAPSE_KEY,
        props: {
          decorations(state) {
            return buildCollapseDecorations(state.doc);
          },
        },
      }),
    ];
  },
}).configure({ levels: [1, 2, 3] });

const FlowrKeepParagraphBelow = Extension.create({
  name: 'flowrKeepParagraphBelow',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('flowrKeepParagraphBelow'),
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const { doc, schema } = newState;
          const insertAt: number[] = [];
          let pos = 0;
          for (let i = 0; i < doc.childCount; i++) {
            const node = doc.child(i);
            if (node.type.name === 'table' || node.type.name === 'horizontalRule') {
              const next = i + 1 < doc.childCount ? doc.child(i + 1) : null;
              if (!next || next.type.name !== 'paragraph') {
                insertAt.push(pos + node.nodeSize);
              }
            }
            pos += node.nodeSize;
          }
          if (!insertAt.length) return null;
          const tr = newState.tr;
          const paragraph = schema.nodes.paragraph.create();
          for (const at of insertAt.sort((a, b) => b - a)) tr.insert(at, paragraph);
          return tr;
        },
      }),
    ];
  },
});

const FlowrShortcuts = Extension.create({
  name: 'flowrShortcuts',
  priority: 1000,
  addKeyboardShortcuts() {
    const selectedDivider = () => {
      const sel = this.editor.state.selection;
      return sel instanceof NodeSelection && sel.node.type.name === 'horizontalRule';
    };
    const MAX_LIST_NESTING = 3;
    const nestableLists = new Set(['bulletList', 'orderedList', 'dashedList']);
    const listNestingDepth = () => {
      const { $from } = this.editor.state.selection;
      let depth = 0;
      for (let d = 1; d <= $from.depth; d++) {
        if (nestableLists.has($from.node(d).type.name)) depth++;
      }
      return depth;
    };
    return {
      'Mod-Alt-0': () => this.editor.chain().focus().setParagraph().run(),
      'Mod-Alt-7': () => this.editor.chain().focus().toggleCodeBlock().run(),
      Backspace: () => {
        if (!selectedDivider()) return false;
        return this.editor.chain().focus().deleteSelection().run();
      },
      Delete: () => {
        if (!selectedDivider()) return false;
        return this.editor.chain().focus().deleteSelection().run();
      },
      Tab: () => {
        if (this.editor.isActive('table')) return this.editor.commands.goToNextCell();
        const depth = listNestingDepth();
        if (depth > 0) {
          if (depth >= MAX_LIST_NESTING) return true;
          return this.editor.commands.sinkListItem('listItem');
        }
        return false;
      },
      'Shift-Tab': () => {
        if (this.editor.isActive('table')) return this.editor.commands.goToPreviousCell();
        const depth = listNestingDepth();
        if (depth > 0) return this.editor.commands.liftListItem('listItem');
        return false;
      },
    };
  },
});

/** Dashed list keeps the legacy Flowr list style. */
const FlowrHorizontalRule = HorizontalRule.extend({
  addNodeView() {
    return ReactNodeViewRenderer(DividerView);
  },
});

const FlowrDashedList = Node.create({
  name: 'dashedList',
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
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute('data-media-width');
          return raw ? Number(raw) : null;
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.mediaWidth ? { 'data-media-width': String(attributes.mediaWidth) } : {},
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
}).configure({ inline: false });

const FlowrVideo = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('src'),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.src ? { src: attributes.src } : {},
      },
      mediaWidth: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute('data-media-width');
          return raw ? Number(raw) : null;
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.mediaWidth ? { 'data-media-width': String(attributes.mediaWidth) } : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: 'video[data-flowr-video]' }, { tag: 'video' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'video',
      mergeAttributes(HTMLAttributes, { 'data-flowr-video': 'true', controls: 'true' }),
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(VideoView);
  },
});

const FlowrMediaItem = Node.create({
  name: 'mediaItem',
  atom: true,
  selectable: false,
  draggable: false,
  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-src') ?? element.getAttribute('src'),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.src ? { 'data-src': attributes.src } : {},
      },
      kind: {
        default: 'image',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-kind') ?? 'image',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-kind': attributes.kind ?? 'image',
        }),
      },
      caption: {
        default: '',
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-caption') ?? element.getAttribute('alt') ?? '',
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.caption ? { 'data-caption': attributes.caption } : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-flowr-media-item]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-flowr-media-item': 'true' })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MediaItemView);
  },
});

const FlowrMediaGrid = Node.create({
  name: 'mediaGrid',
  group: 'block',
  content: 'mediaItem+',
  defining: true,
  addAttributes() {
    return {
      mediaWidth: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute('data-media-width');
          return raw ? Number(raw) : null;
        },
        renderHTML: (attributes: Record<string, unknown>) =>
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
  addNodeView() {
    return ReactNodeViewRenderer(MediaGridView);
  },
});

const FlowrRef = Node.create({
  name: 'flowrRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      kind: {
        default: 'mention',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-kind') ?? 'mention',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-kind': attributes.kind ?? 'mention',
        }),
      },
      ref: {
        default: '',
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-ref') ?? element.getAttribute('href') ?? '',
        renderHTML: (attributes: Record<string, unknown>) => ({ 'data-ref': attributes.ref ?? '' }),
      },
      label: {
        default: '',
        parseHTML: (element: HTMLElement) => element.textContent ?? '',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-label': attributes.label ?? '',
        }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-flowr-ref]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-flowr-ref': 'true', class: 'flowr-ref-pill' }),
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(FlowrRefView);
  },
});

const FlowrInlineMath = Node.create({
  name: 'inlineMath',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-latex') ?? element.textContent ?? '',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-latex': attributes.latex ?? '',
        }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-flowr-math="inline"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-flowr-math': 'inline',
        class: 'flowr-math-inline',
      }),
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(InlineMathView);
  },
});

const FlowrBlockMath = Node.create({
  name: 'blockMath',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-latex') ?? element.textContent ?? '',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-latex': attributes.latex ?? '',
        }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-flowr-math="block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-flowr-math': 'block',
        class: 'flowr-math-block',
      }),
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(BlockMathView);
  },
});

export function buildSolidExtensions(): Extensions {
  return [
    StarterKit.configure({
      heading: false,
      horizontalRule: false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
      },
      trailingNode: false,
      dropcursor: { color: '#4DA3FF', width: 2 },
    }),
    FlowrTableStyle,
    FlowrAlign,
    FlowrHeading,
    FlowrShortcuts,
    FlowrKeepParagraphBelow,
    FlowrHorizontalRule,
    FlowrDashedList,
    FlowrImage,
    FlowrVideo,
    FlowrMediaGrid,
    FlowrMediaItem,
    FlowrRef,
    FlowrInlineMath,
    FlowrBlockMath,
    TableKit.configure({
      table: {
        // Resizing is handled by Flowr's TableChrome solid strip (live colwidth
        // updates); Tiptap's per-cell resize handles are disabled.
        resizable: false,
        cellMinWidth: 80,
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TextStyle,
    Color,
    BackgroundColor,
  ];
}
