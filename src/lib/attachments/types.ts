export type AttachmentKind = 'image' | 'pdf' | 'text' | 'video' | 'audio' | 'other';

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
}

export interface ModelCapabilities {
  provider: string;
  model: string;
  vision: boolean;
  video: boolean;
  maxImageCount: number;
  maxImageBytes: number;
  /** True when the provider couldn't tell us — treated as text-only. */
  unknown?: boolean;
}

export interface AttachmentState {
  status: 'ready' | 'unsupported' | 'error';
  label: string;
  mode?: 'image' | 'video' | 'text' | 'reference';
}

export const MAX_ATTACHMENTS = 8;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_TOTAL_ATTACHMENT_BYTES = 50 * 1024 * 1024;
export const ATTACHMENT_TEXT_CAP = 15_000;
export const PASTE_TEXT_CHARS = 3_000;
export const PASTE_TEXT_LINES = 60;
export const IMAGE_TOKEN_ESTIMATE = 1_000;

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
