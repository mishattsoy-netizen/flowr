import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearModelCapabilityCache, getModelCapabilities } from './modelCapabilities';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

beforeEach(() => clearModelCapabilityCache());
afterEach(() => vi.unstubAllGlobals());

describe('model capability registry', () => {
  it('reads OpenRouter architecture.input_modalities and caches', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        data: [
          { id: 'google/gemini-2.5-flash', architecture: { input_modalities: ['text', 'image'] } },
          { id: 'qwen/qwen3-8b', architecture: { input_modalities: ['text'] } },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchFn);
    const vis = await getModelCapabilities('openrouter', 'google/gemini-2.5-flash');
    expect(vis.vision).toBe(true);
    expect(vis.video).toBe(false);
    expect(vis.maxImageCount).toBeGreaterThan(0);
    const text = await getModelCapabilities('openrouter', 'qwen/qwen3-8b');
    expect(text.vision).toBe(false);
    const again = await getModelCapabilities('openrouter', 'google/gemini-2.5-flash');
    expect(again.vision).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await getModelCapabilities('openrouter', 'google/gemini-2.5-flash');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('treats unknown providers/models as text-only', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: [] })));
    const cap = await getModelCapabilities('openrouter', 'does/not-exist');
    expect(cap.vision).toBe(false);
    expect(cap.video).toBe(false);
    expect(cap.unknown).toBe(true);
  });

  it('uses Ollama /api/show capabilities', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ capabilities: ['completion', 'vision'] })));
    const cap = await getModelCapabilities('ollama', 'llava:latest');
    expect(cap.vision).toBe(true);
    expect(cap.video).toBe(false);
  });

  it('uses LM Studio /api/v0/models metadata and defaults unknown to no-vision', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: [
            { id: 'qwen/qwen3-vl-8b', capabilities: ['vision'] },
            { id: 'qwen/qwen3-8b', capabilities: ['completion'] },
          ],
        }),
      ),
    );
    expect((await getModelCapabilities('lmstudio', 'qwen/qwen3-vl-8b')).vision).toBe(true);
    expect((await getModelCapabilities('lmstudio', 'qwen/qwen3-8b')).vision).toBe(false);
    const missing = await getModelCapabilities('lmstudio', 'missing-model');
    expect(missing.vision).toBe(false);
    expect(missing.unknown).toBe(true);
  });

  it('gives Gemini models vision + video', async () => {
    const cap = await getModelCapabilities('gemini', 'gemini-2.5-flash');
    expect(cap.vision).toBe(true);
    expect(cap.video).toBe(true);
  });
});
