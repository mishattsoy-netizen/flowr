export type NoteMark = {
  type: string;
  attrs?: Record<string, unknown>;
};

export type NoteNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: NoteNode[];
  marks?: NoteMark[];
  text?: string;
};

export type NoteDoc = {
  type: 'doc';
  content: NoteNode[];
};

export const NOTE_MARK_ORDER = ['link', 'textStyle', 'bold', 'italic', 'underline', 'strike', 'code'] as const;

/** Custom node names used by the note editor schema. */
export const NOTE_NODE = {
  doc: 'doc',
  paragraph: 'paragraph',
  heading: 'heading',
  codeBlock: 'codeBlock',
  blockquote: 'blockquote',
  horizontalRule: 'horizontalRule',
  bulletList: 'bulletList',
  dashedList: 'dashedList',
  orderedList: 'orderedList',
  listItem: 'listItem',
  taskList: 'taskList',
  taskItem: 'taskItem',
  table: 'table',
  tableRow: 'tableRow',
  tableHeader: 'tableHeader',
  tableCell: 'tableCell',
  image: 'image',
  video: 'video',
  mediaGrid: 'mediaGrid',
  mediaItem: 'mediaItem',
  flowrRef: 'flowrRef',
  hardBreak: 'hardBreak',
  inlineMath: 'inlineMath',
  blockMath: 'blockMath',
  /** Reserved for Phase 4 interactive blocks; not built in this phase. */
  flowrInteractive: 'flowrInteractive',
} as const;
