"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, RefreshCw } from "lucide-react";
import { APP_VERSION, REPO_URL } from "./catalog";
import { Select, SettingsButton, SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow } from "./kit";
import { localClient } from "@/data/localClient";
import type { UpdateChannel, UpdateCheckResult } from "@/lib/updates/releases";

/**
 * Settings → About: version, updates (real GitHub Releases check via /api/app/updates),
 * update preferences saved in flowr.yaml and links to the repo.
 */

const LINKS: Array<{ title: string; description: string; href: string }> = [
  { title: "GitHub repository", description: "Source code, issues and releases.", href: REPO_URL },
  { title: "Report a bug", description: "Open a new issue on GitHub.", href: `${REPO_URL}/issues/new` },
  { title: "Documentation", description: "Vault format, architecture and the roadmap.", href: `${REPO_URL}/tree/main/docs` },
  { title: "Licence", description: "MIT — free to use, modify and share.", href: `${REPO_URL}/blob/main/LICENSE` },
];

type UpdaterBridge = {
  checkForUpdates?: () => Promise<unknown>;
  installUpdate?: () => Promise<void>;
  configure?: (opts: { auto: boolean; channel: UpdateChannel }) => Promise<unknown>;
  onUpdateDownloaded?: (cb: (info: { version?: string }) => void) => () => void;
  onDownloadProgress?: (cb: (progress: { percent?: number; transferred?: number; total?: number }) => void) => () => void;
  onError?: (cb: (err: string) => void) => () => void;
};

function updaterBridge(): UpdaterBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { flowrUpdater?: UpdaterBridge }).flowrUpdater;
}

export function AboutPage() {
  const [autoUpdate, setAutoUpdate] = useState(true);
  const [channel, setChannel] = useState<UpdateChannel>("alpha");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloadedVersion, setDownloadedVersion] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const requestSeq = useRef(0);

  useEffect(() => {
    let alive = true;
    localClient
      .getConfig({ base: true })
      .then((cfg) => {
        if (!alive) return;
        const u = cfg?.updates;
        const auto = u?.auto !== false;
        const ch: UpdateChannel = u?.channel === "stable" || u?.channel === "beta" || u?.channel === "alpha" ? u.channel : "alpha";
        setAutoUpdate(auto);
        setChannel(ch);
        void updaterBridge()?.configure?.({ auto, channel: ch });
      })
      .catch(() => {})
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const bridge = updaterBridge();
    const offProgress = bridge?.onDownloadProgress?.((p) => {
      const pct = Number(p?.percent);
      if (!Number.isFinite(pct)) return;
      setDownloading(true);
      setDownloadedVersion(null);
      setDownloadError(null);
      setProgress(Math.max(0, Math.min(100, pct)));
    });
    const offDownloaded = bridge?.onUpdateDownloaded?.((info) => {
      setDownloadError(null);
      setDownloading(false);
      setProgress(null);
      setDownloadedVersion(info?.version || result?.latest?.version || "new");
    });
    const offError = bridge?.onError?.((message) => {
      setDownloading(false);
      setProgress(null);
      setDownloadError(message || "Update failed.");
    });
    return () => {
      offProgress?.();
      offDownloaded?.();
      offError?.();
    };
  }, [result?.latest?.version]);

  const save = async (patch: { auto?: boolean; channel?: UpdateChannel }) => {
    const prevAuto = autoUpdate;
    const prevChannel = channel;
    const nextAuto = patch.auto ?? autoUpdate;
    const nextChannel = patch.channel ?? channel;
    setAutoUpdate(nextAuto);
    setChannel(nextChannel);
    setSaveFailed(false);
    if (patch.channel) {
      setResult(null);
      setError(null);
    }
    try {
      await localClient.patchConfig({ updates: { ...(patch.auto !== undefined ? { auto: patch.auto } : {}), ...(patch.channel ? { channel: patch.channel } : {}) } });
      void updaterBridge()?.configure?.({ auto: nextAuto, channel: nextChannel });
    } catch {
      setAutoUpdate(prevAuto);
      setChannel(prevChannel);
      setSaveFailed(true);
    }
  };

  const check = async () => {
    const seq = ++requestSeq.current;
    setChecking(true);
    setError(null);
    setDownloadedVersion(null);
    setProgress(null);
    try {
      const res = await fetch(`/api/app/updates?channel=${encodeURIComponent(channel)}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (seq !== requestSeq.current) return;
      if (!res.ok) {
        setResult(null);
        setError(data?.error || `Could not check for updates (HTTP ${res.status}).`);
        return;
      }
      setResult(data as UpdateCheckResult);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setResult(null);
      setError(err instanceof Error ? err.message : "Could not reach GitHub.");
    } finally {
      if (seq === requestSeq.current) setChecking(false);
    }
  };

  const download = async () => {
    const bridge = updaterBridge();
    if (!bridge?.checkForUpdates) return;
    setDownloading(true);
    setProgress(null);
    setDownloadError(null);
    setDownloadedVersion(null);
    try {
      const res = await bridge.checkForUpdates();
      const obj = res && typeof res === "object" ? (res as Record<string, unknown>) : null;
      const err = typeof obj?.error === "string" ? obj.error : null;
      if (err) {
        setDownloadError(err);
      } else if (typeof obj?.version === "string") {
        setDownloadedVersion(obj.version);
        setProgress(null);
      }
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
      setProgress(null);
    }
  };

  const latest = result?.latest ?? null;
  const desktopBridge = typeof window !== "undefined" ? updaterBridge() : undefined;

  const checkDescription = checking
    ? "Checking GitHub Releases…"
    : error
      ? error
      : result
        ? result.hasUpdate && latest
          ? `Update available: v${latest.version} — you're on ${APP_VERSION}.`
          : latest
            ? `You're up to date on ${APP_VERSION} (newest ${channel} release is v${latest.version}).`
            : `No releases published yet on the ${channel} channel.`
        : "Check GitHub Releases for a newer build.";

  return (
    <SettingsPage title="About" lead="Flowr Local — a calm, local-first workspace whose notes, tasks and canvases are plain files you own.">
      <div className="flex items-center gap-5 rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-5 py-5">
        <div className="font-display text-[42px] leading-none tracking-[-0.02em] text-[var(--bone-100)]">flowr</div>
        <div className="min-w-0 flex-1 border-l border-[var(--bone-8)] pl-5">
          <div className="text-[14px] leading-snug text-[var(--bone-100)]">Flowr Local</div>
          <div className="mt-1 text-[12.5px] leading-none text-[var(--bone-60)]">
            Version {APP_VERSION} · MIT licence
          </div>
          <div className="mt-2 text-[12px] leading-[1.5] text-[var(--bone-35)]">Early alpha — built in public.</div>
        </div>
      </div>

      <SettingsSection label="Updates">
        <SettingsRow
          title="Check for updates"
          description={checkDescription}
          control={
            <SettingsButton variant="secondary" disabled={checking} onClick={() => void check()}>
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} strokeWidth={2} />
              {checking ? "Checking…" : "Check now"}
            </SettingsButton>
          }
        />
        {latest && result?.hasUpdate ? (
          <SettingsRow
            title={`Release v${latest.version}`}
            description={
              downloadedVersion
                ? `Version ${downloadedVersion} is ready — relaunch Flowr to apply it.`
                : downloading
                  ? `Downloading update${progress !== null ? `… ${Math.round(progress)}%` : "…"}`
                  : latest.publishedAt
                    ? `Published ${new Date(latest.publishedAt).toLocaleDateString()}${latest.prerelease ? " · prerelease" : ""}`
                    : "Published on GitHub Releases"
            }
            control={
              <div className="flex items-center gap-2">
                {latest.url ? (
                  <a
                    href={latest.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[var(--bone-10)] px-3 text-[13px] text-[var(--bone-90)] transition-colors hover:bg-[var(--bone-6)]"
                  >
                    View release
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
                  </a>
                ) : null}
                {downloadedVersion ? (
                  <SettingsButton variant="secondary" onClick={() => void updaterBridge()?.installUpdate?.()}>
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
                    Relaunch to update
                  </SettingsButton>
                ) : downloading ? (
                  <SettingsButton variant="secondary" disabled>
                    {progress !== null ? (
                      <Download className="h-3.5 w-3.5" strokeWidth={2} />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
                    )}
                    {progress !== null ? `Downloading… ${Math.round(progress)}%` : "Starting download…"}
                  </SettingsButton>
                ) : desktopBridge?.checkForUpdates ? (
                  <SettingsButton variant="secondary" onClick={() => void download()}>
                    <Download className="h-3.5 w-3.5" strokeWidth={2} />
                    Download update
                  </SettingsButton>
                ) : null}
              </div>
            }
          />
        ) : null}
        {downloadError ? (
          <SettingsRow
            title="Update failed"
            description={downloadError}
          />
        ) : null}
        <SettingsToggleRow
          title="Install updates automatically"
          description="Check GitHub Releases in the background at startup and download new versions; restart applies them. Off: only when you press Check now."
          checked={autoUpdate}
          onChange={(v) => void save({ auto: v })}
        />
        <SettingsRow
          title="Update channel"
          description="Alpha gets features first. Beta adds tested betas and release candidates. Stable only gets full releases."
          control={
            <Select
              ariaLabel="Update channel"
              value={channel}
              onChange={(v) => void save({ channel: (v === "stable" || v === "beta" ? v : "alpha") as UpdateChannel })}
              options={[
                { value: "stable", label: "Stable" },
                { value: "beta", label: "Beta" },
                { value: "alpha", label: "Alpha" },
              ]}
              className="w-[130px]"
            />
          }
        />
      </SettingsSection>

      {saveFailed ? (
        <SettingsNote>Could not save the update preferences — check that the vault is writable and try again.</SettingsNote>
      ) : null}

      <SettingsSection label="Links">
        {LINKS.map((l) => (
          <a
            key={l.title}
            href={l.href}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-6 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-[var(--bone-3)] focus-visible:bg-[var(--bone-3)] focus-visible:outline-none"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[14px] leading-snug text-[var(--bone-100)]">{l.title}</div>
              <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{l.description}</div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[var(--bone-35)]" strokeWidth={1.75} />
          </a>
        ))}
      </SettingsSection>

      <SettingsNote>Built with Next.js, Electron and Excalidraw. © 2026 Misha Tsoi.</SettingsNote>
    </SettingsPage>
  );
}
