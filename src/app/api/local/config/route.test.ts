import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';
import { PROVIDER_KEY_NAMES } from '@/lib/local/providerKeys';

import * as configRoute from './route';

let vaultDir: string;
let prevVault: string | undefined;

type Any = any;
const req = (method: string, body: unknown) =>
  new Request('http://localhost/api/local/config', {
    method,
    ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
const body = (r: Response) => r.json() as Promise<Any>;

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

function stubFetch(handlers: { ollama?: () => Response; lmstudio?: () => Response } = {}) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/tags')) {
      return handlers.ollama ? handlers.ollama() : jsonResponse({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }] });
    }
    if (url.includes('/v1/models')) {
      return handlers.lmstudio ? handlers.lmstudio() : jsonResponse({ data: [{ id: 'qwen2.5-7b-instruct' }] });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  delete process.env.FLOWR_DESKTOP;
  delete process.env.FLOWR_CONFIG_PATH;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-local-'));
  process.env.FLOWR_VAULT = vaultDir;
  stubFetch();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('/api/local/config', () => {
  it('answers 503 while the vault does not exist', async () => {
    expect((await configRoute.GET()).status).toBe(503);
    expect((await configRoute.POST(req('POST', { setKeys: { OPENROUTER_API_KEY: 'x' } }))).status).toBe(503);
    expect((await configRoute.PUT(req('PUT', { model: { provider: 'ollama' } }))).status).toBe(503);
  });

  it('GET reports config, masked keys and probed local models', async () => {
    await initVault(vaultDir);
    const res = await configRoute.GET();
    expect(res.status).toBe(200);
    const j = await body(res);
    expect(j.vaultPath).toBe(vaultDir);
    expect(j.model).toEqual({ provider: 'ollama', model: '', temperature: 0.7, fallbacks: [], favourite_models: [], hidden_models: [], picker_icons: true });
    expect(j.web.backend).toBe('ddgs');
    expect(j.localUrls).toEqual({ ollama_url: 'http://127.0.0.1:11434', lmstudio_url: 'http://127.0.0.1:1234' });
    expect(j.local.ollama).toEqual({ url: 'http://127.0.0.1:11434', reachable: true, models: ['llama3.2:latest', 'qwen2.5:7b'] });
    expect(j.local.lmstudio).toEqual({ url: 'http://127.0.0.1:1234', reachable: true, models: ['qwen2.5-7b-instruct'] });
    for (const name of PROVIDER_KEY_NAMES) {
      expect(j.keys[name]).toEqual({ configured: false, last4: null });
    }
    expect(j.keys).not.toHaveProperty('MCP_TOKEN');
  });

  it('GET ?scope=base answers without probing providers or loading model catalogs', async () => {
    await initVault(vaultDir);
    const fetchFn = vi.fn(async () => {
      throw new Error('base config must not probe providers');
    });
    vi.stubGlobal('fetch', fetchFn);
    const res = await configRoute.GET(new Request('http://localhost/api/local/config?scope=base'));
    expect(res.status).toBe(200);
    const j = await body(res);
    expect(j.vaultPath).toBe(vaultDir);
    expect(j.model.provider).toBe('ollama');
    expect(j.local.ollama).toEqual({ url: 'http://127.0.0.1:11434', reachable: false, models: [] });
    expect(j.local.lmstudio).toEqual({ url: 'http://127.0.0.1:1234', reachable: false, models: [] });
    expect(j.cloud).toEqual({ openrouter: [], gemini: [] });
    expect(j.modelMeta).toEqual({});
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('GET marks unreachable local servers without failing', async () => {
    await initVault(vaultDir);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    const j = await body(await configRoute.GET());
    expect(j.local.ollama).toEqual({ url: 'http://127.0.0.1:11434', reachable: false });
    expect(j.local.lmstudio).toEqual({ url: 'http://127.0.0.1:1234', reachable: false });
  });

  it('POST stores a key in .flowr/.env and only returns masked state', async () => {
    await initVault(vaultDir);
    const secret = 'sk-or-v1-abcdef1234567890wxyz';
    const res = await configRoute.POST(req('POST', { setKeys: { OPENROUTER_API_KEY: `  ${secret}  ` } }));
    expect(res.status).toBe(200);
    const text = await res.clone().text();
    expect(text).not.toContain(secret);
    const j = JSON.parse(text);
    expect(j.keys.OPENROUTER_API_KEY).toEqual({ configured: true, last4: 'wxyz' });
    expect(j.keys.GEMINI_API_KEY).toEqual({ configured: false, last4: null });

    const envFile = await fs.readFile(path.join(vaultDir, '.flowr/.env'), 'utf8');
    expect(envFile).toContain(`OPENROUTER_API_KEY=${secret}`);

    // a second set replaces in place, clear removes it
    await configRoute.POST(req('POST', { setKeys: { OPENROUTER_API_KEY: 'sk-or-v1-newkey9999' } }));
    let env = await fs.readFile(path.join(vaultDir, '.flowr/.env'), 'utf8');
    expect(env).toContain('OPENROUTER_API_KEY=sk-or-v1-newkey9999');
    expect(env).not.toContain(secret);

    const cleared = await body(await configRoute.POST(req('POST', { clearKeys: ['OPENROUTER_API_KEY'] })));
    expect(cleared.keys.OPENROUTER_API_KEY).toEqual({ configured: false, last4: null });
    env = await fs.readFile(path.join(vaultDir, '.flowr/.env'), 'utf8');
    expect(env).not.toContain('OPENROUTER_API_KEY');
  });

  it('POST rejects unknown key names and empty values', async () => {
    await initVault(vaultDir);
    const unknown = await configRoute.POST(req('POST', { setKeys: { NOT_A_FLOWR_KEY: 'x' } }));
    expect(unknown.status).toBe(400);
    expect((await body(unknown)).error).toContain('unknown key: NOT_A_FLOWR_KEY');
    expect((await configRoute.POST(req('POST', { clearKeys: ['RESEND_KEY'] }))).status).toBe(400);
    const empty = await configRoute.POST(req('POST', { setKeys: { GEMINI_API_KEY: '   ' } }));
    expect(empty.status).toBe(400);
    expect((await body(empty)).error).toBe('value for GEMINI_API_KEY is required');
  });

  it('PUT agent.preset round-trips and expands the preset auto-compress default', async () => {
    await initVault(vaultDir);
    const g0 = await body(await configRoute.GET());
    expect(g0.agent.preset).toBe('default');
    const light = await body(await configRoute.PUT(req('PUT', { agent: { preset: 'light' } })));
    expect(light.agent).toMatchObject({ preset: 'light', auto_compress_at: 0.75 });
    const max = await body(await configRoute.PUT(req('PUT', { agent: { preset: 'max', auto_compress_at: 0.88 } })));
    expect(max.agent).toMatchObject({ preset: 'max', auto_compress_at: 0.88 });
    const g1 = await body(await configRoute.GET());
    expect(g1.agent).toMatchObject({ preset: 'max', auto_compress_at: 0.88 });
    expect((await configRoute.PUT(req('PUT', { agent: { preset: 'nope' } }))).status).toBe(400);
  });

  it('PUT shell round-trips mode, lists and timeout; invalid values are rejected', async () => {
    await initVault(vaultDir);
    const g0 = await body(await configRoute.GET());
    expect(g0.shell).toEqual({ mode: 'auto', allow: [], deny: [], timeout_s: 60 });
    const put = await body(
      await configRoute.PUT(
        req('PUT', { shell: { mode: 'allowlist', allow: ['  Git ', 'git', 'npm  run'], deny: ['docker rm'], timeout_s: 9999 } }),
      ),
    );
    expect(put.shell).toEqual({ mode: 'allowlist', allow: ['git', 'npm run'], deny: ['docker rm'], timeout_s: 600 });
    const g1 = await body(await configRoute.GET());
    expect(g1.shell.mode).toBe('allowlist');
    expect(g1.shell.allow).toEqual(['git', 'npm run']);
    expect((await configRoute.PUT(req('PUT', { shell: { mode: 'nope' } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { shell: { allow: [1, 2] } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { shell: { timeout_s: 'fast' } }))).status).toBe(400);
  });

  it('PUT skills round-trips disabled/seeded lists; invalid values are rejected', async () => {
    await initVault(vaultDir);
    const g0 = await body(await configRoute.GET());
    expect(g0.skills.disabled).toEqual([]);
    expect(g0.skills.seeded).toContain('deep-research');
    const put = await body(
      await configRoute.PUT(req('PUT', { skills: { disabled: ['  gamma ', 'gamma'], seeded: ['alpha'] } })),
    );
    expect(put.skills).toEqual({ disabled: ['gamma'], seeded: ['alpha'] });
    const g1 = await body(await configRoute.GET());
    expect(g1.skills.disabled).toEqual(['gamma']);
    expect((await configRoute.PUT(req('PUT', { skills: { disabled: 'gamma' } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { skills: { seeded: [1] } }))).status).toBe(400);
  });


  it('PUT model_capabilities validates, persists and clears overrides', async () => {
    await initVault(vaultDir);
    const put = await configRoute.PUT(
      req('PUT', {
        model_capabilities: {
          'ollama:custom-vl': { vision: true, pdf: true, tools: true, context_window: 32768 },
          'lmstudio:other': { vision: false },
        },
      }),
    );
    expect(put.status).toBe(200);
    const j = await body(put);
    expect(j.modelCapabilities).toEqual({
      'ollama:custom-vl': { vision: true, pdf: true, tools: true, context_window: 32768 },
      'lmstudio:other': { vision: false },
    });
    const g = await body(await configRoute.GET());
    expect(g.modelCapabilities['ollama:custom-vl'].vision).toBe(true);
    expect((await configRoute.PUT(req('PUT', { model_capabilities: { 'bad key': { vision: true } } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { model_capabilities: { 'ollama:x': { vision: 'yes' } } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { model_capabilities: { 'ollama:x': { context_window: 100 } } }))).status).toBe(400);
    const cleared = await body(await configRoute.PUT(req('PUT', { model_capabilities: {} })));
    expect(cleared.modelCapabilities).toEqual({});
  });


  it('PUT media validates and persists transcription settings', async () => {
    await initVault(vaultDir);
    const okRes = await configRoute.PUT(req('PUT', { media: { whisper_model: 'small', language: 'CS', max_duration_min: 45, cookies_file: 'C:/cookies.txt' } }));
    expect(okRes.status).toBe(200);
    const j = await body(okRes);
    expect(j.media).toEqual({ whisper_model: 'small', language: 'cs', max_duration_min: 45, cookies_file: 'C:/cookies.txt' });
    const g = await body(await configRoute.GET());
    expect(g.media.whisper_model).toBe('small');
    expect(g.media.language).toBe('cs');
    expect((await configRoute.PUT(req('PUT', { media: { whisper_model: 'huge' } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { media: { language: 'not a language' } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { media: { max_duration_min: 0 } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { media: { max_duration_min: 361 } }))).status).toBe(400);
    const auto = await body(await configRoute.PUT(req('PUT', { media: { language: 'auto' } })));
    expect(auto.media.language).toBe('');
    expect(auto.media.whisper_model).toBe('small');
  });


  it('PUT persists fallback chain, reliability and picker preferences', async () => {
    await initVault(vaultDir);
    const res = await configRoute.PUT(
      req('PUT', {
        model: {
          fallbacks: ['gemini:gemini-2.5-flash', 'openrouter:openai/gpt-4o-mini'],
          retries: 3,
          retry_delay_s: 5,
          switch_on_fail: false,
          favourite_models: ['ollama:qwen2.5:7b'],
          hidden_models: ['lmstudio:qwen2.5-7b-instruct'],
          picker_icons: false,
        },
      }),
    );
    expect(res.status).toBe(200);
    const j = await body(res);
    expect(j.model.fallbacks).toEqual(['gemini:gemini-2.5-flash', 'openrouter:openai/gpt-4o-mini']);
    expect(j.model.retries).toBe(3);
    expect(j.model.retry_delay_s).toBe(5);
    expect(j.model.switch_on_fail).toBe(false);
    expect(j.model.favourite_models).toEqual(['ollama:qwen2.5:7b']);
    expect(j.model.hidden_models).toEqual(['lmstudio:qwen2.5-7b-instruct']);
    expect(j.model.picker_icons).toBe(false);
    const g = await body(await configRoute.GET());
    expect(g.model).toMatchObject(j.model);
    // Clearing arrays works (replace semantics, not merge).
    const cleared = await body(await configRoute.PUT(req('PUT', { model: { fallbacks: [], favourite_models: [], hidden_models: [], picker_icons: true } })));
    expect(cleared.model.fallbacks).toEqual([]);
    expect(cleared.model.favourite_models).toEqual([]);
    expect(cleared.model.hidden_models).toEqual([]);
    expect((await configRoute.PUT(req('PUT', { model: { retries: 9 } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { model: { retry_delay_s: 3 } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { model: { fallbacks: Array(4).fill('gemini:x') } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { model: { favourite_models: ['badkey'] } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { model: { switch_on_fail: 'yes' } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { model: { picker_icons: 'yes' } }))).status).toBe(400);
  });

  it('accepts a hidden_models list larger than 500 keys (turn all off for big catalogues)', async () => {
    await initVault(vaultDir);
    const keys = Array.from({ length: 700 }, (_, i) => `openrouter:vendor/model-${i}`);
    const res = await configRoute.PUT(req('PUT', { model: { hidden_models: keys } }));
    expect(res.status).toBe(200);
    const j = await body(res);
    expect(j.model.hidden_models).toHaveLength(700);
  });

  it('PUT round-trips profile, ui.startup/confirm_delete/appearance, notifications, usage and updates; bad values are rejected', async () => {
    await initVault(vaultDir);
    const g0 = await body(await configRoute.GET());
    expect(g0.profile).toEqual({ name: '' });
    expect(g0.notifications).toEqual({ desktop: true, task_reminders: true, reminder_lead_min: 15, notify_on_ai_finish: true, notify_on_approval: true, notify_on_error: true });
    expect(g0.usage).toEqual({ budget: null, warn_pct: 80, warn: true });
    expect(g0.updates).toEqual({ auto: true, channel: 'alpha' });
    expect(g0.ui.startup).toEqual({ view: 'last' });
    expect(g0.ui.confirm_delete).toBe(true);
    expect(g0.ui.appearance).toEqual({
      theme: 'dark',
      accent: 'blue',
      font: 'sans',
      sidebar_density: 'comfortable',
      reduce_motion: false,
      sidebar_colored_icons: true,
      interface_zoom: 100,
      text_size: 15,
    });

    const put = await body(
      await configRoute.PUT(
        req('PUT', {
          profile: { name: '  Misha ' },
          notifications: { desktop: false, task_reminders: false, reminder_lead_min: 60, notify_on_ai_finish: false, notify_on_approval: false, notify_on_error: false },
          usage: { budget: 12.345, warn_pct: 90, warn: false },
          updates: { auto: false, channel: 'beta' },
          ui: { startup: { view: 'home' }, confirm_delete: false, chat: { mode: 'code' }, appearance: { theme: 'auto', accent: 'red', font: 'serif', sidebar_density: 'compact', reduce_motion: true, sidebar_colored_icons: false, interface_zoom: 110, text_size: 18 } },
        }),
      ),
    );
    expect(put.profile).toEqual({ name: 'Misha' });
    expect(put.notifications).toEqual({ desktop: false, task_reminders: false, reminder_lead_min: 60, notify_on_ai_finish: false, notify_on_approval: false, notify_on_error: false });
    expect(put.usage).toEqual({ budget: 12.35, warn_pct: 90, warn: false });
    expect(put.updates).toEqual({ auto: false, channel: 'beta' });
    expect(put.ui.startup).toEqual({ view: 'home' });
    expect(put.ui.confirm_delete).toBe(false);
    expect(put.ui.appearance).toEqual({ theme: 'auto', accent: 'red', font: 'serif', sidebar_density: 'compact', reduce_motion: true, sidebar_colored_icons: false, interface_zoom: 110, text_size: 18 });

    // Persisted on disk and survives a fresh GET.
    const g1 = await body(await configRoute.GET());
    expect(g1.profile.name).toBe('Misha');
    expect(g1.ui.confirm_delete).toBe(false);
    expect(g1.ui.appearance.interface_zoom).toBe(110);
    expect(g1.notifications.reminder_lead_min).toBe(60);
    expect(g1.updates.channel).toBe('beta');
    expect(g1.ui.chat.tool_cards).toBe('keep');
    expect(g1.ui.chat.mode).toBe('code');

    // ui.chat.mode only accepts chat | code (5m.8a).
    const badMode = await configRoute.PUT(req('PUT', { ui: { chat: { mode: 'fancy' } } }));
    expect(badMode.status).toBe(400);

    // usage.budget can be cleared back to null.
    const cleared = await body(await configRoute.PUT(req('PUT', { usage: { budget: null } })));
    expect(cleared.usage).toEqual({ budget: null, warn_pct: 90, warn: false });

    // Rejections.
    expect((await configRoute.PUT(req('PUT', { profile: { name: 42 } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { notifications: { desktop: 'yes' } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { notifications: { reminder_lead_min: 30 } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { usage: { budget: -1 } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { usage: { warn_pct: 0 } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { updates: { channel: 'nightly' } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { ui: { startup: { view: 'dashboard' } } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { ui: { confirm_delete: 'no' } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { ui: { appearance: { theme: 'sepia' } } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { ui: { appearance: { accent: 'teal' } } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { ui: { appearance: { interface_zoom: 112 } } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { ui: { appearance: { sidebar_colored_icons: 'yes' } } }))).status).toBe(400);
    expect((await configRoute.PUT(req('PUT', { ui: { appearance: { text_size: 21 } } }))).status).toBe(400);
  });

  it('PUT patches model and local urls into flowr.yaml; bad values are rejected', async () => {
    await initVault(vaultDir);
    const res = await configRoute.PUT(
      req('PUT', { model: { provider: 'ollama', model: 'qwen2.5:7b' }, local: { ollama_url: 'http://192.168.1.50:11434' } }),
    );
    expect(res.status).toBe(200);
    const j = await body(res);
    expect(j.model).toEqual({ provider: 'ollama', model: 'qwen2.5:7b', temperature: 0.7, fallbacks: [], favourite_models: [], hidden_models: [], picker_icons: true });
    expect(j.web.backend).toBe('ddgs');
    expect(j.localUrls.ollama_url).toBe('http://192.168.1.50:11434');
    expect(j.localUrls.lmstudio_url).toBe('http://127.0.0.1:1234');

    const yaml = await fs.readFile(path.join(vaultDir, 'flowr.yaml'), 'utf8');
    expect(yaml).toContain('qwen2.5:7b');
    expect(yaml).toContain('http://192.168.1.50:11434');

    const bad = await configRoute.PUT(req('PUT', { model: { provider: 'not-a-provider' } }));
    expect(bad.status).toBe(400);
    expect((await configRoute.PUT(req('PUT', {}))).status).toBe(400);
  });
});
