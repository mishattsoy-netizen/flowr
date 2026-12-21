import type { AttachmentMeta, AttachmentState, ModelCapabilities } from './types';

function modelLabel(cap: ModelCapabilities): string {
  return cap.model || cap.provider || 'this model';
}

/** Per-chip state: what the model will actually receive for this attachment. */
export function attachmentState(att: AttachmentMeta, cap: ModelCapabilities | null): AttachmentState {
  if (att.error) return { status: 'error', label: att.error };
  if (!cap) return { status: 'ready', label: 'Checking model…' };
  const name = modelLabel(cap);
  switch (att.kind) {
    case 'image':
      if (!cap.vision) return { status: 'unsupported', label: `Image — ${name} can’t view images` };
      if (att.size > cap.maxImageBytes) {
        return { status: 'error', label: `Image is too large for ${name} (max ${Math.round(cap.maxImageBytes / (1024 * 1024))} MB)` };
      }
      return { status: 'ready', label: 'Image · sent as image', mode: 'image' };
    case 'video':
      if (!cap.video) return { status: 'unsupported', label: `Video — not supported by ${name}` };
      return { status: 'ready', label: 'Video · sent as video', mode: 'video' };
    case 'pdf':
      if (!att.chars) {
        return { status: 'unsupported', label: att.notice || 'PDF — no readable text (scanned PDF?)' };
      }
      return { status: 'ready', label: att.truncated ? 'PDF · text extracted (truncated)' : 'PDF · text extracted', mode: 'text' };
    case 'text':
      return {
        status: 'ready',
        label: att.truncated ? 'Text · extracted (truncated)' : 'Text · extracted',
        mode: 'text',
      };
    case 'audio':
      return { status: 'unsupported', label: 'Audio — transcription not supported yet' };
    default:
      return { status: 'unsupported', label: att.notice || 'Unsupported file type' };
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
  if (!reason && totalBytes > 50 * 1024 * 1024) {
    reason = 'Attachments exceed the 50 MB total limit';
  }
  return { ok: !reason, states, reason };
}
