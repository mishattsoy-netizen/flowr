import { describe, expect, it } from 'vitest';
import { attachmentState, validateAttachments } from './rules';
import type { AttachmentMeta, ModelCapabilities } from './types';

const cap = (over: Partial<ModelCapabilities> = {}): ModelCapabilities => ({
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  vision: true,
  video: true,
  pdf: true,
  maxImageCount: 2,
  maxImageBytes: 1024,
  ...over,
});

const att = (over: Partial<AttachmentMeta> = {}): AttachmentMeta => ({
  id: 'aaaaaaaaaaaaaaaa',
  kind: 'image',
  name: 'shot.png',
  mime: 'image/png',
  size: 100,
  path: 'assets/chat/aaaaaaaaaaaaaaaa.png',
  ...over,
});

describe('attachment capability rules', () => {
  it('sends images only to vision models', () => {
    expect(attachmentState(att(), cap()).status).toBe('ready');
    expect(attachmentState(att(), cap()).label).toContain('sent as image');
    const textOnly = cap({ provider: 'ollama', model: 'qwen3', vision: false });
    expect(attachmentState(att(), textOnly)).toMatchObject({ status: 'unsupported' });
    expect(attachmentState(att(), textOnly).label).toContain('can’t view images');
  });

  it('gates video on native support', () => {
    const v = att({ kind: 'video', name: 'clip.mp4', mime: 'video/mp4', path: 'assets/chat/aaaaaaaaaaaaaaaa.mp4' });
    expect(attachmentState(v, cap()).status).toBe('ready');
    const noVideo = cap({ video: false });
    expect(attachmentState(v, noVideo)).toMatchObject({ status: 'ready', mode: 'reference', label: 'Video · transcribe with media_transcribe' });
  });

  it('sends PDFs as files natively, page images for vision models, or extracted text for text-only models', () => {
    const pdf = att({ kind: 'pdf', mime: 'application/pdf', chars: 1200 });
    expect(attachmentState(pdf, cap({ pdf: true }))).toMatchObject({ status: 'ready', mode: 'pdf' });
    expect(attachmentState(pdf, cap({ pdf: true })).label).toContain('sent as file');
    // vision without native PDF: text + rendered page images
    expect(attachmentState(pdf, cap({ pdf: false, vision: true }))).toMatchObject({ status: 'ready', mode: 'pdf-pages' });
    expect(attachmentState(pdf, cap({ pdf: false, vision: true })).label).toBe('PDF · text + page images');
    // text-only model: extracted text
    expect(attachmentState(pdf, cap({ pdf: false, vision: false })).label).toContain('text extracted');
    // scanned PDF works natively when the model takes files, and as page images with vision
    const scanned = att({ kind: 'pdf', mime: 'application/pdf', chars: 0, notice: 'scanned' });
    expect(attachmentState(scanned, cap({ pdf: true })).status).toBe('ready');
    expect(attachmentState(scanned, cap({ pdf: false, vision: true }))).toMatchObject({ status: 'ready', mode: 'pdf-pages' });
    expect(attachmentState(scanned, cap({ pdf: false, vision: true })).label).toBe('PDF · page images (no selectable text)');
    expect(attachmentState(scanned, cap({ pdf: false, vision: false })).status).toBe('unsupported');
  });

  it('allows audio for transcription and rejects other binaries clearly', () => {
    expect(attachmentState(att({ kind: 'audio', mime: 'audio/mpeg' }), cap())).toMatchObject({ status: 'ready', mode: 'reference', label: 'Audio · transcribe with media_transcribe' });
    expect(attachmentState(att({ kind: 'other', mime: 'application/zip' }), cap()).status).toBe('unsupported');
  });

  it('enforces image count and size limits before send', () => {
    const three = [att({ id: '1' }), att({ id: '2' }), att({ id: '3' })];
    const v = validateAttachments(three, cap({ maxImageCount: 2 }));
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('Too many images');
    const big = validateAttachments([att({ size: 2048 })], cap({ maxImageBytes: 1024 }));
    expect(big.ok).toBe(false);
    expect(big.reason).toContain('too large');
    const ok = validateAttachments([att({ id: '1' }), att({ id: '2' })], cap());
    expect(ok.ok).toBe(true);
  });
});
