import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';

import * as filesRoute from './route';

let vaultDir: string;
let prevVault: string | undefined;

const get = (segments: string[]) =>
  filesRoute.GET(new Request('http://localhost/api/vault/design/files/x'), {
    params: Promise.resolve({ path: segments }),
  });

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-design-files-'));
  process.env.FLOWR_VAULT = vaultDir;
  await initVault(vaultDir);
});

afterEach(async () => {
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('GET /api/vault/design/files/<slug>/<file>', () => {
  it('serves the installed preview.html with its base href repointed at the files route', async () => {
    const res = await get(['flowr', 'preview.html']);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('<base href="/api/vault/design/files/flowr/">');
    expect(html).not.toContain('../../../design/flowr/');
  });

  it('serves tokens.css and bundled woff2 fonts with the right content types', async () => {
    const css = await get(['flowr', 'tokens.css']);
    expect(css.status).toBe(200);
    expect(css.headers.get('content-type')).toContain('text/css');
    expect(await css.text()).toContain('@font-face');

    const font = await get(['flowr', 'assets', 'fonts', 'crimsontext-400-latin.woff2']);
    expect(font.status).toBe(200);
    expect(font.headers.get('content-type')).toBe('font/woff2');
    expect((await font.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  });

  it('falls back to the shipped library for systems that are not installed in the vault', async () => {
    await fs.rm(path.join(vaultDir, 'design', 'ledger'), { recursive: true, force: true });
    const res = await get(['ledger', 'preview.html']);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Ledger');
  });

  it('rejects traversal, markdown and unknown slugs', async () => {
    expect((await get(['flowr', '..', 'flowr', 'DESIGN.md'])).status).toBe(404);
    expect((await get(['flowr', 'DESIGN.md'])).status).toBe(404);
    expect((await get(['flowr', 'nope.html'])).status).toBe(404);
    expect((await get(['../../etc', 'passwd'])).status).toBe(404);
    expect((await get(['flowr'])).status).toBe(404);
  });
});
