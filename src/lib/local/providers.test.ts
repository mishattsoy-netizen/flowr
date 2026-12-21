import { afterEach, describe, expect, it, vi } from 'vitest';
import { listCloudModels } from './providers';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('listCloudModels', () => {
  it('lists Gemini models that support generateContent without the models/ prefix', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({
          models: [
            { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
            { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
          ],
        }),
      ),
    );
    const models = await listCloudModels('gemini', 'AIza-test-key-gemini-1');
    expect(models).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);
  });

  it('returns an empty list (no throw) when the provider call fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: 'nope' }, 401)),
    );
    expect(await listCloudModels('gemini', 'AIza-test-key-gemini-2')).toEqual([]);
  });

  it('lists OpenRouter model ids sorted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ data: [{ id: 'z/omega' }, { id: 'a/alpha' }] })),
    );
    expect(await listCloudModels('openrouter', 'sk-or-test-key-3')).toEqual(['a/alpha', 'z/omega']);
  });
});
