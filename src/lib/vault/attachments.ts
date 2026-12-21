import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import {
  ATTACHMENT_TEXT_CAP,
  MAX_ATTACHMENTS,
  MAX_MEDIA_BYTES,
  MAX_TOTAL_ATTACHMENT_BYTES,
  maxAttachmentBytes,
  type AttachmentKind,
  type AttachmentMeta,
} from '@/lib/attachments/types';

export const TEMP_DIR_REL = '.flowr/cache/attachments/tmp';
export const TEXT_DIR_REL = '.flowr/cache/attachments/text';
export const META_DIR_REL = '.flowr/cache/attachments/meta';
export const CHAT_ASSETS_REL = 'assets/chat';
export const MAX_PDF_PAGES = 25;

const SAFE_ASSET_RE = /^assets\/chat\/[a-f0-9]{16}\.[a-z0-9]{1,8}$/;
const SAFE_TEMP_RE = /^\.flowr\/cache\/attachments\/tmp\/[a-f0-9]{16}\.[a-z0-9]{1,8}$/;
const SAFE_TEXT_RE = /^\.flowr\/cache\/attachments\/text\/[a-f0-9]{16}\.txt$/;
const SAFE_ID_RE = /^[a-f0-9]{16}$/;

const EXECUTABLE_EXTS = new Set([
  '.exe', '.bat', '.cmd', '.ps1', '.msi', '.com', '.scr', '.dll', '.vbs', '.vbe', '.wsf', '.wsh', '.app', '.jar', '.lnk', '.reg',
]);

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.yaml', '.yml', '.log', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.rb', '.go', '.rs', '.java', '.c', '.h', '.cpp', '.css', '.scss', '.html', '.htm', '.xml', '.toml', '.ini', '.env', '.sql', '.svg',
]);

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md', 'text/csv': 'csv', 'application/json': 'json',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
  'audio/ogg': 'ogg', 'audio/mp4': 'm4a',
};

export class AttachmentError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AttachmentError';
    this.status = status;
  }
}

export function sanitizeAttachmentName(raw: string): string {
  const base = path.basename(String(raw || 'file')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const cleaned = base.replace(/[\\/:*?"<>|]+/g, '_');
  return (cleaned || 'file').slice(0, 140);
}

export function isAllowedAttachmentPath(relPath: string): boolean {
  return SAFE_ASSET_RE.test(relPath) || SAFE_TEMP_RE.test(relPath);
}

export function isAllowedTextCachePath(relPath: string): boolean {
  return SAFE_TEXT_RE.test(relPath);
}

export function resolveVaultRel(vaultDir: string, relPath: string): string {
  if (!isAllowedAttachmentPath(relPath) && !isAllowedTextCachePath(relPath)) {
    throw new AttachmentError('Invalid attachment path.');
  }
  const root = path.resolve(vaultDir);
  const abs = path.resolve(root, relPath);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new AttachmentError('Invalid attachment path.');
  return abs;
}

function startsWithBytes(buf: Buffer, sig: number[], offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (buf[offset + i] !== sig[i]) return false;
  return true;
}

/** Sniff MIME by content (magic signatures) with a conservative extension fallback. */
export function sniffMime(buf: Buffer, filename: string): string {
  if (startsWithBytes(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWithBytes(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a') return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
  if (startsWithBytes(buf, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand.includes('qt')) return 'video/quicktime';
    if (brand.includes('M4A')) return 'audio/mp4';
    return 'video/mp4';
  }
  if (buf.subarray(0, 3).toString('ascii') === 'ID3' || startsWithBytes(buf, [0xff, 0xfb])) return 'audio/mpeg';
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
  if (startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04])) return 'application/zip';
  // Text / code / SVG (no NUL bytes in the head).
  const head = buf.subarray(0, Math.min(buf.length, 4096));
  if (!head.includes(0)) {
    const s = head.toString('utf8').trimStart().toLowerCase();
    if (s.startsWith('<svg') || (s.startsWith('<?xml') && s.includes('<svg'))) return 'image/svg+xml';
    if (s.startsWith('{') || s.startsWith('[')) return 'application/json';
    if (s.startsWith('<!doctype html') || s.startsWith('<html')) return 'text/html';
    if (s.startsWith('<?xml')) return 'text/xml';
    const ext = path.extname(filename).toLowerCase();
    if (TEXT_EXTS.has(ext)) return MIME_BY_EXT[ext] || 'text/plain';
    // Heuristic: mostly printable UTF-8 counts as text.
    let printable = 0;
    for (const b of head) if (b === 9 || b === 10 || b === 13 || (b >= 32 && b !== 127)) printable += 1;
    if (head.length > 0 && printable / head.length > 0.95) return 'text/plain';
  }
  const ext = path.extname(filename).toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export function classifyKind(mime: string): AttachmentKind {
  if (mime === 'image/svg+xml') return 'text';
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('text/') || mime === 'application/json') return 'text';
  return 'other';
}

function imageDimensions(buf: Buffer, mime: string): { width?: number; height?: number } {
  try {
    if (mime === 'image/png' && buf.length >= 24) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime === 'image/gif' && buf.length >= 10) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (mime === 'image/webp' && buf.length >= 30) {
      const chunk = buf.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (chunk === 'VP8 ' && buf.length >= 30) return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L' && buf.length >= 25) {
        const b = buf.readUInt32LE(21);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
    }
    if (mime === 'image/jpeg') {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i += 1; continue; }
        const marker = buf[i + 1];
        i += 2;
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (marker === 0xda) break;
        const len = buf.readUInt16BE(i);
        if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
          return { height: buf.readUInt16BE(i + 3), width: buf.readUInt16BE(i + 5) };
        }
        i += len;
      }
    }
  } catch {
    /* dimensions are best-effort */
  }
  return {};
}

function headTailCap(text: string, cap: number): { text: string; truncated: boolean } {
  if (text.length <= cap) return { text, truncated: false };
  const markerBudget = 180;
  const budget = Math.max(500, cap - markerBudget);
  const headLen = Math.floor(budget * 0.75);
  const tailLen = budget - headLen;
  const omitted = text.length - headLen - tailLen;
  const marker = `\n\n[… truncated: omitted ${omitted} chars of ${text.length}; showing first ${headLen} and last ${tailLen} chars. Full extracted text is cached in the vault …]\n\n`;
  return { text: text.slice(0, headLen).trimEnd() + marker + text.slice(text.length - tailLen).trimStart(), truncated: true };
}

async function extractPdfText(buf: Buffer): Promise<{ text: string; pages: number; notice?: string }> {
  // Dynamic import keeps pdfjs out of the client bundle and out of routes that never touch PDFs.
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as {
    getDocument: (opts: Record<string, unknown>) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str?: string }> }>; cleanup?: () => void }>; destroy: () => Promise<void> }> };
  };
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buf),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  }).promise;
  try {
    const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
    const chunks: string[] = [];
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const lineParts: string[] = [];
      for (const item of content.items) {
        if (typeof item.str === 'string') lineParts.push(item.str);
      }
      const text = lineParts.join(' ').replace(/[ \t]+/g, ' ').trim();
      if (text) chunks.push(`--- Page ${p} ---\n${text}`);
    }
    const text = chunks.join('\n\n');
    if (!text.trim()) {
      return { text: '', pages: doc.numPages, notice: 'No selectable text found — this looks like a scanned PDF.' };
    }
    return { text, pages: doc.numPages };
  } finally {
    await doc.destroy().catch(() => {});
  }
}

async function writeTextCache(vaultDir: string, id: string, fullText: string, cap = ATTACHMENT_TEXT_CAP): Promise<{ textPath: string; chars: number; truncated: boolean; preview: string }> {
  const { text, truncated } = headTailCap(fullText, cap);
  const rel = `${TEXT_DIR_REL}/${id}.txt`;
  const abs = resolveVaultRel(vaultDir, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, text, 'utf8');
  return { textPath: rel, chars: fullText.length, truncated, preview: fullText.slice(0, 240) };
}

async function writeMeta(vaultDir: string, meta: AttachmentMeta): Promise<void> {
  const dir = path.join(vaultDir, META_DIR_REL);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${meta.id}.json`), JSON.stringify(meta), 'utf8');
}

export async function loadAttachmentMeta(vaultDir: string, id: string): Promise<AttachmentMeta | null> {
  if (!SAFE_ID_RE.test(id)) return null;
  try {
    const raw = await fs.readFile(path.join(vaultDir, META_DIR_REL, `${id}.json`), 'utf8');
    const j = JSON.parse(raw) as AttachmentMeta;
    return j && typeof j === 'object' && j.id === id ? j : null;
  } catch {
    return null;
  }
}

/** Store one uploaded file, extract its preview/text, write metadata and text cache. */
export async function storeAttachment(
  vaultDir: string,
  input: { name: string; bytes: Buffer },
  opts: { temp?: boolean } = {},
): Promise<AttachmentMeta> {
  const name = sanitizeAttachmentName(input.name);
  const ext = path.extname(name).toLowerCase();
  if (EXECUTABLE_EXTS.has(ext)) throw new AttachmentError('Executable files can’t be attached.');
  const bytes = input.bytes;
  if (!bytes.length) throw new AttachmentError('File is empty.');
  if (bytes.length > MAX_MEDIA_BYTES) {
    throw new AttachmentError(`File is too large — max ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB.`);
  }
  if (startsWithBytes(bytes, [0x4d, 0x5a]) || startsWithBytes(bytes, [0x7f, 0x45, 0x4c, 0x46])) {
    throw new AttachmentError('Executable files can’t be attached.');
  }
  const mime = sniffMime(bytes, name);
  const kind = classifyKind(mime);
  const kindLimit = maxAttachmentBytes(kind);
  if (bytes.length > kindLimit) {
    const label = kind === 'pdf' ? 'PDF' : kind === 'video' || kind === 'audio' ? 'Audio/video' : kind === 'image' ? 'Image' : 'File';
    throw new AttachmentError(`${label} is too large — max ${Math.round(kindLimit / (1024 * 1024))} MB.`);
  }
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const outExt = EXT_BY_MIME[mime] || (ext.replace(/^\./, '').replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin');
  const rel = opts.temp ? `${TEMP_DIR_REL}/${id}.${outExt}` : `${CHAT_ASSETS_REL}/${id}.${outExt}`;
  const abs = resolveVaultRel(vaultDir, rel);
  let deduped = false;
  try {
    await fs.access(abs);
    deduped = true;
  } catch {
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, bytes);
  }

  const meta: AttachmentMeta = {
    id, kind, name, mime, size: bytes.length, path: rel,
  };
  try {
    if (kind === 'text') {
      const rawText = bytes.toString('utf8').replace(/\u0000/g, '');
      const cached = await writeTextCache(vaultDir, id, rawText);
      Object.assign(meta, cached);
    } else if (kind === 'pdf') {
      const pdf = await extractPdfText(bytes);
      meta.pages = pdf.pages;
      if (pdf.text.trim()) {
        const cached = await writeTextCache(vaultDir, id, pdf.text);
        Object.assign(meta, cached);
      } else {
        meta.chars = 0;
        meta.notice = pdf.notice;
      }
    } else if (kind === 'image') {
      Object.assign(meta, imageDimensions(bytes, mime));
    } else if (kind === 'video') {
      // metadata only; duration parsing is a later pass
    } else if (kind === 'audio') {
      meta.notice = 'Audio transcription isn’t available yet.';
    } else {
      meta.notice = mime === 'application/zip'
        ? 'Archive and Office files aren’t supported yet — export as PDF or text.'
        : 'This file type isn’t supported yet.';
    }
  } catch (err) {
    meta.error = `Couldn’t read this file: ${err instanceof Error ? err.message : String(err)}`;
  }
  // Keep dedupe flag out of persisted metadata; useful for tests via returned field.
  void deduped;
  await writeMeta(vaultDir, meta);
  return meta;
}

/** Resolve client-sent attachment ids into trusted server metadata. */
export async function resolveAttachmentsForSend(
  vaultDir: string,
  input: unknown,
  opts: { temp?: boolean } = {},
): Promise<AttachmentMeta[]> {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new AttachmentError('Invalid attachments.');
  if (input.length > MAX_ATTACHMENTS) throw new AttachmentError(`Too many attachments — max ${MAX_ATTACHMENTS} per message.`);
  const out: AttachmentMeta[] = [];
  let total = 0;
  for (const raw of input) {
    const id = raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string' ? (raw as { id: string }).id : '';
    const meta = await loadAttachmentMeta(vaultDir, id);
    if (!meta) throw new AttachmentError('An attachment expired — remove it and add the file again.');
    if (opts.temp && !meta.path.startsWith(`${TEMP_DIR_REL}/`)) {
      // temp chats always store in the temp cache; vault assets are also readable, keep them.
    }
    const abs = resolveVaultRel(vaultDir, meta.path);
    try {
      const st = await fs.stat(abs);
      if (!st.isFile()) throw new Error('not a file');
      if (st.size > maxAttachmentBytes(meta.kind)) {
        throw new AttachmentError(`${meta.name} is too large — max ${Math.round(maxAttachmentBytes(meta.kind) / (1024 * 1024))} MB.`);
      }
      total += st.size;
      if (total > MAX_TOTAL_ATTACHMENT_BYTES) throw new AttachmentError('Attachments exceed the 50 MB total limit.');
    } catch (err) {
      if (err instanceof AttachmentError) throw err;
      throw new AttachmentError(`${meta.name} is no longer on disk — remove it and add it again.`);
    }
    out.push(meta);
  }
  return out;
}

export async function readAttachmentText(vaultDir: string, meta: Pick<AttachmentMeta, 'textPath'>): Promise<string> {
  if (!meta.textPath || !isAllowedTextCachePath(meta.textPath)) return '';
  try {
    const abs = resolveVaultRel(vaultDir, meta.textPath);
    return await fs.readFile(abs, 'utf8');
  } catch {
    return '';
  }
}

export async function readAttachmentBytes(vaultDir: string, relPath: string): Promise<{ bytes: Buffer; mime: string }> {
  const abs = resolveVaultRel(vaultDir, relPath);
  const bytes = await fs.readFile(abs);
  return { bytes, mime: sniffMime(bytes, path.basename(relPath)) };
}

/** Remove all temp chat attachments (called on service start / temp cleanup). */
export async function cleanupTempAttachments(vaultDir: string): Promise<number> {
  const dir = path.join(vaultDir, TEMP_DIR_REL);
  let removed = 0;
  try {
    for (const name of await fs.readdir(dir)) {
      await fs.rm(path.join(dir, name), { force: true, recursive: true });
      removed += 1;
    }
  } catch {
    /* no temp dir yet */
  }
  return removed;
}

/** Remove files under assets/chat that no chat transcript references (after chat delete / startup). */
export async function cleanupOrphanAttachments(vaultDir: string): Promise<string[]> {
  const chatsDir = path.join(vaultDir, 'chats');
  const assetsDir = path.join(vaultDir, CHAT_ASSETS_REL);
  const referenced = new Set<string>();
  try {
    for (const entry of await fs.readdir(chatsDir)) {
      if (!entry.endsWith('.md')) continue;
      try {
        const body = await fs.readFile(path.join(chatsDir, entry), 'utf8');
        for (const m of body.matchAll(/assets\/chat\/[a-f0-9]{16}\.[a-z0-9]{1,8}/g)) referenced.add(m[0]);
      } catch {
        /* unreadable chat file */
      }
    }
  } catch {
    return [];
  }
  const removed: string[] = [];
  try {
    for (const entry of await fs.readdir(assetsDir)) {
      const rel = `${CHAT_ASSETS_REL}/${entry}`;
      if (!SAFE_ASSET_RE.test(rel) || referenced.has(rel)) continue;
      await fs.rm(path.join(assetsDir, entry), { force: true });
      removed.push(rel);
    }
  } catch {
    /* no assets dir */
  }
  return removed;
}
