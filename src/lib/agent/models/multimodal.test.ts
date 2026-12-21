import { afterEach, describe, expect, it, vi } from 'vitest';
import { openaiCompat } from './openaiCompat';
import { ollama } from './ollama';
import { gemini } from './gemini';
import { lastRequestBody, sse, streamResponse, stubFetch, ndjsonResponse } from './testHelpers';
import type { ModelAttachment } from './types';

const img: ModelAttachment = { kind: 'image', mime: 'image/png', data: Buffer.from([1, 2, 3]), name: 'shot.png' };
const b64 = Buffer.from([1, 2, 3]).toString('base64');

afterEach(() => vi.unstubAllGlobals());

describe('multimodal adapters', () => {
  it('openaiCompat sends user images as image_url data URLs for vision models', async () => {
    const fetchFn = stubFetch(() =>
      streamResponse(sse([{ choices: [{ delta: { content: 'a cat' }, finish_reason: 'stop' }] }])),
    );
    const client = openaiCompat({ provider: 'openrouter', baseUrl: 'http://x/v1', model: 'vis', apiKey: 'k' });
    await client.chat({ messages: [{ role: 'user', content: 'what is this?', attachments: [img] }] });
    const body = lastRequestBody(fetchFn);
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    expect(Array.isArray(messages[0].content)).toBe(true);
    expect(messages[0].content).toEqual([
      { type: 'text', text: 'what is this?' },
      { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
    ]);
  });

  it('openaiCompat sends native PDFs as file parts and Gemini as inlineData PDF', async () => {
    const fetchFn = stubFetch(() =>
      streamResponse(sse([{ choices: [{ delta: { content: 'summarized' }, finish_reason: 'stop' }] }])),
    );
    const pdf: ModelAttachment = { kind: 'pdf', mime: 'application/pdf', data: Buffer.from('%PDF-1.4'), name: 'doc.pdf' };
    const oa = openaiCompat({ provider: 'openrouter', baseUrl: 'http://x/v1', model: 'vis', apiKey: 'k' });
    await oa.chat({ messages: [{ role: 'user', content: 'read this', attachments: [pdf] }] });
    const body = lastRequestBody(fetchFn);
    const messages = body.messages as Array<{ content: unknown }>;
    expect(messages[0].content).toEqual([
      { type: 'text', text: 'read this' },
      { type: 'file', file: { filename: 'doc.pdf', file_data: `data:application/pdf;base64,${Buffer.from('%PDF-1.4').toString('base64')}` } },
    ]);

    const gemFetch = stubFetch(() =>
      streamResponse(sse([{ candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] }])),
    );
    const gem = gemini({ apiKey: 'k', model: 'gemini-2.5-flash', baseUrl: 'http://gem' });
    await gem.chat({ messages: [{ role: 'user', content: 'read', attachments: [pdf] }] });
    const gbody = lastRequestBody(gemFetch);
    const contents = gbody.contents as Array<{ parts: Array<Record<string, unknown>> }>;
    expect(contents[0].parts).toEqual([
      { text: 'read' },
      { inlineData: { mimeType: 'application/pdf', data: Buffer.from('%PDF-1.4').toString('base64') } },
    ]);
  });

  it('ollama sends images as base64 on the user message', async () => {
    const fetchFn = stubFetch(() =>
      ndjsonResponse([{ model: 'llava', message: { role: 'assistant', content: 'ok' }, done: true }]),
    );
    const client = ollama({ model: 'llava', baseUrl: 'http://127.0.0.1:11434' });
    await client.chat({ messages: [{ role: 'user', content: 'look', attachments: [img] }] });
    const body = lastRequestBody(fetchFn);
    const messages = body.messages as Array<Record<string, unknown>>;
    expect(messages[0].images).toEqual([b64]);
    expect(messages[0].content).toBe('look');
  });

  it('gemini sends inlineData parts for images and video', async () => {
    const fetchFn = stubFetch(() =>
      streamResponse(sse([{ candidates: [{ content: { role: 'model', parts: [{ text: 'seen' }] }, finishReason: 'STOP' }] }])),
    );
    const client = gemini({ apiKey: 'k', model: 'gemini-2.5-flash', baseUrl: 'http://gem' });
    const video: ModelAttachment = { kind: 'video', mime: 'video/mp4', data: Buffer.from([9, 8]), name: 'v.mp4' };
    await client.chat({ messages: [{ role: 'user', content: 'describe', attachments: [img, video] }] });
    const body = lastRequestBody(fetchFn);
    const contents = body.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    expect(contents[0].parts).toEqual([
      { text: 'describe' },
      { inlineData: { mimeType: 'image/png', data: b64 } },
      { inlineData: { mimeType: 'video/mp4', data: Buffer.from([9, 8]).toString('base64') } },
    ]);
  });
});
