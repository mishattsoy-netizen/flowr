import pkg from '../../../../../package.json';
import {
  buildUpdateResult,
  isUpdateChannel,
  type UpdateChannel,
  type UpdateCheckResult,
} from '@/lib/updates/releases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/app/updates?channel=alpha|beta|stable
 * Checks GitHub Releases for the Flowr repository and compares with the running version.
 * Public data — a GITHUB_TOKEN env var is optional (raises the 60 req/h anonymous limit).
 */

const OWNER = 'mishattsoy-netizen';
const REPO = 'flowr';
const CACHE_TTL_MS = 5 * 60 * 1000;

const cache = new Map<UpdateChannel, { at: number; body: UpdateCheckResult & { checkedAt: string } }>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const rawChannel = url.searchParams.get('channel');
  const channel: UpdateChannel = rawChannel === null ? 'alpha' : isUpdateChannel(rawChannel) ? rawChannel : 'alpha';
  if (rawChannel !== null && !isUpdateChannel(rawChannel)) {
    return json({ error: 'channel must be stable, beta or alpha.' }, 400);
  }

  const hit = cache.get(channel);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return json(hit.body);

  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Flowr-Updater',
    };
    const token = process.env.GITHUB_TOKEN?.trim();
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=50`, {
      headers,
      cache: 'no-store',
    });
    if (res.status === 403 || res.status === 429) {
      return json({ error: 'GitHub rate limit reached — try again in a few minutes.' }, 502);
    }
    if (!res.ok) {
      return json({ error: `GitHub returned ${res.status} while checking releases.` }, 502);
    }
    const releases = (await res.json()) as unknown;
    const list = Array.isArray(releases) ? releases : [];
    const result = buildUpdateResult(pkg.version, channel, list);
    const body = { ...result, checkedAt: new Date().toISOString() };
    cache.set(channel, { at: Date.now(), body });
    return json(body);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Could not reach GitHub.' }, 502);
  }
}
