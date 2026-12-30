import type { EditorBlock } from '@/data/store.types';
import type { BrainNodeFrontmatter, NoteFrontmatter, TaskFrontmatter } from '../schemas';
import type { CanvasFile } from '../canvasFormat';

/** Typed views over vault files returned by the repository (see ./index.ts). */

export interface NoteEntity {
  id: string;
  title: string;
  path: string;
  icon?: string;
  tags: string[];
  created: string;
  updated: string;
  blocks: EditorBlock[];
  /** Raw Markdown body (source of truth; includes Flowr-only markers the legacy block parser doesn't model). */
  markdown?: string;
}

export interface CanvasEntity {
  id: string;
  title: string;
  path: string;
  background: CanvasFile['background'];
  scene: CanvasFile['scene'];
}

export interface TaskEntity extends TaskFrontmatter {
  path: string;
  body: string;
}

export interface BrainNode extends BrainNodeFrontmatter {
  path: string;
  content: string;
}

export interface BrainEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  from_side?: 'top' | 'right' | 'bottom' | 'left' | null;
  to_side?: 'top' | 'right' | 'bottom' | 'left' | null;
}

export interface BrainGraph {
  nodes: BrainNode[];
  edges: BrainEdge[];
}

export interface ChatSummary {
  id: string;
  title: string;
  path: string;
  model?: string;
  /** Provider id used by this chat's last turn (e.g. gemini, lmstudio). */
  model_provider?: string;
  /** Model id used by this chat's last turn. */
  model_id?: string;
  /** Where the chat started: 'telegram' for Telegram-channel chats (icon in history). */
  channel?: string;
  /** Top-level surface: ordinary vault chat vs Code workspace session. */
  session_mode?: 'chat' | 'code';
  /** Code sessions only: assigned project/repo root; absent = Unsorted. */
  project_root?: string;
  project_name?: string;
  /** Set on branch chats (Slice 5k.7): the parent chat this one was branched from. */
  branched_from?: { chatId: string; title: string; turnIndex: number };
  created: string;
  updated: string;
  favorite?: boolean;
  archived?: boolean;
  /** Persisted summary of all but the last 2 rounds (/compress or auto-compress). */
  summary?: string;
  /** Number of leading turns (messages) the summary replaces. */
  summary_covers?: number;
  /** Token counts recorded when the chat was last compressed (for the before/after card). */
  tokensBefore?: number;
  tokensAfter?: number;
  /** The latest assistant turn has an unresolved in-chat card (questionnaire / delete confirm). */
  needs_input?: boolean;
  /** The latest assistant turn has an undismissed error card. */
  error_pending?: boolean;
}

export interface ChatEntity extends ChatSummary {
  body: string;
}

export interface TreeEntry {
  path: string;
  parent: string | null;
  kind: 'folder' | 'note' | 'canvas' | 'page';
  id: string | null;
  title: string;
  /** Last-edited time (epoch ms) from the vault index; folders carry their newest descendant's time. */
  updated?: number;
}

export interface PageEntity {
  id: string
  title: string
  path: string
  code: string
  /** Content hash (12 hex chars) — pass back as baseVersion on a full rewrite. */
  version: string
  created: string
  updated: string
}

export interface PageSummary {
  id: string
  title: string
  path: string
  updated: string
}

export interface CreatePageInput {
  id?: string
  title: string
  code: string
  /** Folder under notes/ (default "notes"). */
  parentPath?: string
}

export interface UpdatePagePatch {
  title?: string
  code?: string
  /** Find/replace edits (preferred over a full rewrite). */
  edits?: Array<{ find: string; replace: string }>
  /** Required with `code`: must match the current version. */
  baseVersion?: string
}

export interface CreateNoteInput {
  /** Client-chosen vault id (n_ + 8 hex); generated when omitted. */
  id?: string;
  title: string;
  /** e.g. "notes/Flowr" — defaults to "notes" */
  parentPath?: string;
  blocks?: EditorBlock[];
  /** Raw Markdown body (takes precedence over blocks when provided). */
  markdown?: string;
  tags?: string[];
  icon?: string;
}

export interface UpdateNotePatch {
  title?: string;
  blocks?: EditorBlock[];
  /** Raw Markdown body (preferred for the solid-page editor; preserves Flowr-only markers). */
  markdown?: string;
  tags?: string[];
  icon?: string;
}

export interface CreateTaskInput {
  /** Client-chosen vault id (t_ + 8 hex); generated when omitted. */
  id?: string;
  title: string;
  status?: 'todo' | 'in-progress' | 'done';
  priority?: 'low' | 'medium' | 'high' | null;
  due?: string | null;
  end_date?: string | null;
  folder?: string | null;
  tag?: string | null;
  tags?: string[];
  body?: string;
}

export interface UpdateTaskPatch {
  title?: string;
  status?: 'todo' | 'in-progress' | 'done';
  /** shorthand: true → status 'done' + completed_at, false → status 'todo' + no completed_at */
  done?: boolean;
  priority?: 'low' | 'medium' | 'high' | null;
  due?: string | null;
  end_date?: string | null;
  folder?: string | null;
  tag?: string | null;
  body?: string;
}

export interface CreateBrainNodeInput {
  type: BrainNodeFrontmatter['type'];
  label: string;
  content?: string;
  priority?: number;
  pinned?: boolean;
  enabled?: boolean;
  position?: { x: number; y: number } | null;
  links?: BrainNodeFrontmatter['links'];
  tag_name?: string;
  tag_color?: string;
  ref?: string;
  section_id?: string;
}

export interface UpdateBrainNodePatch {
  label?: string;
  content?: string;
  priority?: number;
  pinned?: boolean;
  enabled?: boolean;
  position?: { x: number; y: number } | null;
  links?: BrainNodeFrontmatter['links'];
  tag_name?: string | null;
  tag_color?: string | null;
  ref?: string | null;
  section_id?: string | null;
  active_from?: string | null;
  active_until?: string | null;
}

export interface AppendTurnInput {
  role: 'user' | 'assistant';
  content: string;
  toolLog?: string;
  /** Serialized turn meta JSON (see lib/chat/transcript formatTurnMeta). */
  meta?: string;
}

export type { NoteFrontmatter };