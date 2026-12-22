export type AttachmentKind = 'image' | 'pdf' | 'text' | 'video' | 'audio' | 'other';

export interface ImageTwin {
  /** One-line gist for compact manifest lines. */
  summary: string
  /** Detailed visual description (subjects, action, setting, layout, colors, style). */
  description: string
  /** All legible text transcribed exactly. */
  ocrText?: string
  /** Chart/diagram/UI-specific data: axes, values, labels, panels, controls. */
  visualData?: string
  /** Uncertain/unreadable caveats. */
  notes?: string
  generatedAt?: number
  model?: string
}

export interface AttachmentMeta {
  /** Content-addressed sha256 prefix (16 hex chars). */
  id: string;
  kind: AttachmentKind;
  name: string;
  mime: string;
  size: number;
  /** Vault-relative path: `assets/chat/<id>.<ext>` or `.flowr/cache/attachments/tmp/<id>.<ext>`. */
  path: string;
  width?: number;
  height?: number;
  pages?: number;
  /** Number of characters of extracted text (text/PDF). */
  chars?: number;
  /** True when the extracted text cache is head/tail truncated. */
  truncated?: boolean;
  /** Vault-relative cached extracted text (never duplicated into the transcript). */
  textPath?: string;
  /** Small preview text for UI/tooltips. */
  preview?: string;
  /** Extraction failed for this file; chip shows this and sending is blocked. */
  error?: string;
  /** Non-blocking notice (e.g. scanned PDF without text). */
  notice?: string;
  /** First-seen epoch ms for assets (used by list/search). */
  createdAt?: number;
  /** Saved caption/OCR summary for images so non-vision or compacted turns can recall them. */
  caption?: string;
  /** Structured digital twin of an image (summary + detailed description + OCR + visual data). */
  twin?: ImageTwin;
}

export interface ModelCapabilities {
  provider: string;
  model: string;
  vision: boolean;
  video: boolean;
  /** Model accepts PDF/file input natively (sent as a file, not extracted text). */
  pdf: boolean;
  maxImageCount: number;
  maxImageBytes: number;
  /** Provider accepts audio input natively (5f.3 override; transcription is 5j). */
  audio?: boolean;
  /** Provider supports tool calling (manual override hint). */
  tools?: boolean;
  /** Manual context-window override in tokens (5f.3). */
  contextWindow?: number;
  /** True when a manual override changed any detected capability. */
  overridden?: boolean;
  /** True when the provider couldn't tell us — treated as text-only. */
  unknown?: boolean;
}

export interface AttachmentState {
  status: 'ready' | 'unsupported' | 'error';
  label: string;
  mode?: 'image' | 'video' | 'pdf' | 'pdf-pages' | 'text' | 'reference';
}

// Limits aligned with Hermes desktop/gateway attachments:
// 10 files per message; images 25 MB; PDF 50 MB / 25 pages; audio/video 64 MB.
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_MEDIA_BYTES = 64 * 1024 * 1024;
export const MAX_TOTAL_ATTACHMENT_BYTES = 100 * 1024 * 1024;
export const ATTACHMENT_TEXT_CAP = 15_000;
export const PASTE_TEXT_CHARS = 3_000;
export const PASTE_TEXT_LINES = 60;
export const IMAGE_TOKEN_ESTIMATE = 1_000;

export function maxAttachmentBytes(kind: AttachmentKind): number {
  if (kind === 'pdf') return MAX_PDF_BYTES;
  if (kind === 'video' || kind === 'audio') return MAX_MEDIA_BYTES;
  return MAX_ATTACHMENT_BYTES;
}

/** Coarse client-side guess before upload (server sniffs real MIME). */
export function guessAttachmentKind(name: string, mime?: string): AttachmentKind {
  const m = (mime || '').toLowerCase();
  const ext = name.toLowerCase().split('.').pop() || '';
  if (m.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return 'image';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (m.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(ext)) return 'video';
  if (m.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return 'audio';
  if (isOfficeArchiveMime(m)) return 'text';
  if (['docx', 'xlsx', 'xls', 'pptx', 'epub', 'zip'].includes(ext)) return 'text';
  if (m.startsWith('text/') || m === 'application/json' || ['txt', 'md', 'markdown', 'csv', 'json', 'yaml', 'yml', 'log'].includes(ext)) return 'text';
  return 'other';
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function formatCharCount(n: number): string {
  if (n < 1000) return `${n}`;
  if (n < 10000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n / 1000)}k`;
}

export function attachmentUrl(att: Pick<AttachmentMeta, 'path'>): string {
  return `/api/vault/attachments?path=${encodeURIComponent(att.path)}`;
}

export function isImageAttachment(att: Pick<AttachmentMeta, 'kind' | 'mime'>): boolean {
  return att.kind === 'image' && att.mime.startsWith('image/') && att.mime !== 'image/svg+xml';
}

export function attachmentFileName(att: Pick<AttachmentMeta, 'name'>): string {
  return att.name.replace(/[\\/:*?"<>|]+/g, '_') || 'attachment';
}

export const OFFICE_MIMES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/epub+zip',
  'application/zip',
]);

/** Human label for extractable Office/archive documents; null for ordinary text/images/etc. */
export function isOfficeArchiveMime(mime: string): boolean {
  return OFFICE_MIMES.has((mime || '').toLowerCase())
}

export function documentKindLabel(name: string, mime: string): string | null {
  const m = (mime || '').toLowerCase()
  if (m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'Word document'
  if (m === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || m === 'application/vnd.ms-excel') return 'Spreadsheet'
  if (m === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') return 'Presentation'
  if (m === 'application/epub+zip') return 'EPUB'
  if (m === 'application/zip') return 'Archive'
  if (/\.docx$/i.test(name)) return 'Word document'
  if (/\.(xlsx|xls)$/i.test(name)) return 'Spreadsheet'
  if (/\.pptx$/i.test(name)) return 'Presentation'
  if (/\.epub$/i.test(name)) return 'EPUB'
  if (/\.zip$/i.test(name)) return 'Archive'
  return null
}

export function attachmentTypeLabel(att: { name: string; kind: string; mime: string }): string {
  const doc = documentKindLabel(att.name, att.mime)
  if (doc) return doc
  if (att.kind === 'image') return 'Image'
  if (att.kind === 'text') return 'Text'
  if (att.kind === 'pdf') return 'PDF'
  return att.kind.toUpperCase()
}
