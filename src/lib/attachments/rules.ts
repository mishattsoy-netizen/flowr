import { MAX_TOTAL_ATTACHMENT_BYTES } from './types';
import { documentKindLabel, type AttachmentMeta, type AttachmentState, type ModelCapabilities } from './types';

function modelLabel(cap: ModelCapabilities): string {
  return cap.model || cap.provider || 'this model';
}

/** Per-chip state: what the model will actually receive for this attachment. */
export function attachmentState(att: AttachmentMeta, cap: ModelCapabilities | null): AttachmentState {
  if (!cap) {
    if (att.error) return { status: 'error', label: att.error };
    return { status: 'ready', label: 'Checking model…' };
  }
  const name = modelLabel(cap);
  switch (att.kind) {
    case 'image':
      if (att.error) return { status: 'error', label: att.error };
      if (!cap.vision) {
        if (att.twin?.description || att.twin?.summary) {
          return { status: 'ready', label: 'Image · sent as saved description', mode: 'text' };
        }
        return { status: 'unsupported', label: `Image — ${name} can’t view images` };
      }
      if (att.size > cap.maxImageBytes) {
        return { status: 'error', label: `Image is too large for ${name} (max ${Math.round(cap.maxImageBytes / (1024 * 1024))} MB)` };
      }
      return { status: 'ready', label: 'Image · sent as image', mode: 'image' };
    case 'video':
      if (att.error) return { status: 'error', label: att.error };
      if (!cap.video) return { status: 'ready', label: 'Video · transcribe with media_transcribe', mode: 'reference' };
      return { status: 'ready', label: 'Video · sent as video', mode: 'video' };
    case 'pdf':
      // Native PDF input → send the file; vision models without native PDF → rendered page images (+ text);
      // text-only models → extracted text; no text and no vision → explicit scanned-PDF notice.
      if (att.error) return { status: 'error', label: att.error };
      if (cap.pdf && att.path) return { status: 'ready', label: 'PDF · sent as file', mode: 'pdf' };
      if (cap.vision && att.path) {
        if (att.chars) {
          return { status: 'ready', label: 'PDF · text + page images', mode: 'pdf-pages' };
        }
        return {
          status: 'ready',
          label: att.notice ? 'PDF · page images (no selectable text)' : 'PDF · page images',
          mode: 'pdf-pages',
        };
      }
      if (!att.chars) {
        return { status: 'unsupported', label: att.notice || 'PDF — no readable text (scanned PDF?)' };
      }
      return { status: 'ready', label: att.truncated ? 'PDF · text extracted (truncated)' : 'PDF · text extracted', mode: 'text' };
    case 'text': {
      if (att.error) return { status: 'error', label: att.error };
      if (!att.chars) return { status: 'unsupported', label: att.notice || 'No readable text in this file' };
      const base = documentKindLabel(att.name, att.mime) ?? 'Text';
      return {
        status: 'ready',
        label: att.truncated ? `${base} · extracted (truncated)` : `${base} · extracted`,
        mode: 'text',
      };
    }
    case 'audio':
      if (att.error) return { status: 'error', label: att.error };
      return { status: 'ready', label: 'Audio · transcribe with media_transcribe', mode: 'reference' };
    default:
      return att.error
        ? { status: 'error', label: att.error }
        : { status: 'unsupported', label: att.notice || 'Unsupported file type' };
  }
}

export interface AttachmentsValidation {
  ok: boolean;
  states: Record<string, AttachmentState>;
  /** First blocking reason, ready to show in the composer hint. */
  reason: string | null;
}

export function validateAttachments(
  attachments: AttachmentMeta[],
  cap: ModelCapabilities | null,
): AttachmentsValidation {
  const states: Record<string, AttachmentState> = {};
  let imageCount = 0;
  let totalBytes = 0;
  let reason: string | null = null;
  for (const att of attachments) {
    totalBytes += att.size;
    let st = attachmentState(att, cap);
    if (att.kind === 'image' && cap?.vision) {
      imageCount += 1;
      if (imageCount > cap.maxImageCount) {
        st = { status: 'error', label: `Too many images — ${modelLabel(cap)} accepts ${cap.maxImageCount}` };
      }
    }
    states[att.id] = st;
    if (st.status !== 'ready' && !reason) reason = st.label;
  }
  if (!reason && totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
    reason = `Attachments exceed the ${Math.round(MAX_TOTAL_ATTACHMENT_BYTES / (1024 * 1024))} MB total limit`;
  }
  return { ok: !reason, states, reason };
}
