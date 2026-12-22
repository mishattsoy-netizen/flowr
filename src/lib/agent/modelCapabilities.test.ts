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
          { id: 'google/gemini-2.5-flash', architecture: { input_modalities: ['text', 'image', 'pdf'] } },
          { id: 'qwen/qwen3-8b', architecture: { input_modalities: ['text'] } },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchFn);
    const vis = await getModelCapabilities('openrouter', 'google/gemini-2.5-flash');
    expect(vis.vision).toBe(true);
    expect(vis.video).toBe(false);
    expect(vis.maxImageCount).toBeGreaterThan(0);
    expect(vis.pdf).toBe(true);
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
    expect(cap.pdf).toBe(false);
  });

  it('uses LM Studio /api/v0/models metadata, including type vlm, and defaults unknown to no-vision', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: [
            { id: 'qwen/qwen3-vl-8b', capabilities: ['vision'] },
            { id: 'muse-glimmer-1.5-30b-uncensored', type: 'vlm', capabilities: ['tool_use'] },
            { id: 'qwen/qwen3-8b', type: 'llm', capabilities: ['tool_use'] },
          ],
        }),
      ),
    );
    expect((await getModelCapabilities('lmstudio', 'qwen/qwen3-vl-8b')).vision).toBe(true);
    // Real LM Studio returns type: "vlm" (capabilities only lists tool_use) for vision models.
    expect((await getModelCapabilities('lmstudio', 'muse-glimmer-1.5-30b-uncensored')).vision).toBe(true);
    expect((await getModelCapabilities('lmstudio', 'qwen/qwen3-8b')).vision).toBe(false);
    const missing = await getModelCapabilities('lmstudio', 'missing-model');
    expect(missing.vision).toBe(false);
    expect(missing.unknown).toBe(true);
  });


  it('applies manual overrides immediately and updates label limits', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ capabilities: ['completion'] })));
    const cfg = {
      local: { ollama_url: 'http://127.0.0.1:11434', lmstudio_url: 'http://127.0.0.1:1234' },
      model_capabilities: {
        'ollama:custom-vl': { vision: true, pdf: true, tools: true, context_window: 32_768 },
      },
    };
    const cap = await getModelCapabilities('ollama', 'custom-vl', cfg);
    expect(cap.vision).toBe(true);
    expect(cap.pdf).toBe(true);
    expect(cap.tools).toBe(true);
    expect(cap.contextWindow).toBe(32_768);
    expect(cap.maxImageCount).toBeGreaterThan(0);
    expect(cap.overridden).toBe(true);
    const off = await getModelCapabilities('ollama', 'custom-vl', {
      ...cfg,
      model_capabilities: { 'ollama:custom-vl': { vision: false } },
    });
    expect(off.vision).toBe(false);
    expect(off.maxImageCount).toBe(0);
  });

  it('gives Gemini models vision + video', async () => {
    const cap = await getModelCapabilities('gemini', 'gemini-2.5-flash');
    expect(cap.vision).toBe(true);
    expect(cap.video).toBe(true);
    expect(cap.pdf).toBe(true);
  });
});
