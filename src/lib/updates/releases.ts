/**
 * Update check against GitHub Releases (no extra service, no API key needed).
 * Pure logic lives here so it can be unit-tested; the API route does the fetch.
 */

export type UpdateChannel = "stable" | "beta" | "alpha";

export interface ReleaseInfo {
  version: string;
  tag: string;
  name: string;
  url: string;
  prerelease: boolean;
  publishedAt: string | null;
  notes: string;
}

export interface UpdateCheckResult {
  current: string;
  channel: UpdateChannel;
  latest: ReleaseInfo | null;
  hasUpdate: boolean;
}

interface GitHubRelease {
  tag_name?: string;
  name?: string | null;
  html_url?: string;
  prerelease?: boolean;
  draft?: boolean;
  published_at?: string | null;
  body?: string | null;
}

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/;

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseVersion(raw: string): ParsedVersion | null {
  const m = SEMVER_RE.exec(raw.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split(".") : [],
  };
}

/** Semver ordering with prerelease precedence (-alpha < -beta < release). */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (const k of ["major", "minor", "patch"] as const) {
    if (pa[k] !== pb[k]) return pa[k] > pb[k] ? 1 : -1;
  }
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const n = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < n; i++) {
    const x = pa.prerelease[i];
    const y = pb.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      if (Number(x) !== Number(y)) return Number(x) > Number(y) ? 1 : -1;
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

/**
 * Which releases a channel accepts:
 * stable → only full releases; beta → + -beta / -rc prereleases; alpha → everything.
 */
export function releaseMatchesChannel(version: string, channel: UpdateChannel): boolean {
  const p = parseVersion(version);
  if (!p) return false;
  if (p.prerelease.length === 0) return true;
  if (channel === "alpha") return true;
  if (channel === "stable") return false;
  const pre = p.prerelease.join(".").toLowerCase();
  return pre.includes("beta") || pre.includes("rc");
}

function toReleaseInfo(r: GitHubRelease): ReleaseInfo | null {
  const tag = typeof r.tag_name === "string" ? r.tag_name.trim() : "";
  const parsed = parseVersion(tag);
  if (!tag || !parsed) return null;
  const version = `${parsed.major}.${parsed.minor}.${parsed.patch}${parsed.prerelease.length ? "-" + parsed.prerelease.join(".") : ""}`;
  return {
    version,
    tag,
    name: (r.name && r.name.trim()) || tag,
    url: r.html_url || "",
    prerelease: !!r.prerelease || parsed.prerelease.length > 0,
    publishedAt: r.published_at ?? null,
    notes: (r.body || "").trim(),
  };
}

/** Pick the newest published, non-draft release accepted by the channel. */
export function pickLatestRelease(releases: GitHubRelease[], channel: UpdateChannel): ReleaseInfo | null {
  let best: ReleaseInfo | null = null;
  for (const raw of releases) {
    if (!raw || raw.draft) continue;
    const info = toReleaseInfo(raw);
    if (!info) continue;
    if (!releaseMatchesChannel(info.version, channel)) continue;
    if (!best || compareVersions(info.version, best.version) > 0) best = info;
  }
  return best;
}

export function buildUpdateResult(
  current: string,
  channel: UpdateChannel,
  releases: GitHubRelease[],
): UpdateCheckResult {
  const latest = pickLatestRelease(releases, channel);
  return {
    current,
    channel,
    latest,
    hasUpdate: !!latest && compareVersions(latest.version, current) > 0,
  };
}

export function isUpdateChannel(v: unknown): v is UpdateChannel {
  return v === "stable" || v === "beta" || v === "alpha";
}
