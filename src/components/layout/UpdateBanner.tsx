"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Check } from 'lucide-react';
import { isDesktop } from '@/lib/env';
import { localClient } from '@/data/localClient';
import { APP_VERSION } from '@/components/settings/catalog';

type UpdatePhase = 'idle' | 'checking' | 'downloading' | 'ready' | 'up-to-date' | 'available' | 'error';

/** How long the "Flowr is up to date" confirmation stays visible before hiding itself. */
export const UPDATED_TOAST_MS = 4000;

type UpdaterBridge = {
  checkForUpdates?: () => Promise<unknown>;
  installUpdate?: () => Promise<void>;
  configure?: (opts: { auto: boolean; channel: string }) => Promise<unknown>;
  onUpdateAvailable?: (cb: (info: { version?: string }) => void) => () => void;
  onUpdateDownloaded?: (cb: (info: { version?: string }) => void) => () => void;
  onDownloadProgress?: (cb: (progress: { percent?: number; transferred?: number; total?: number }) => void) => () => void;
  onError?: (cb: (err: string) => void) => () => void;
};

function getUpdater(): UpdaterBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { flowrUpdater?: UpdaterBridge }).flowrUpdater;
}

function errorFromResult(res: unknown): string | null {
  if (!res || typeof res !== 'object') return null;
  const err = (res as { error?: unknown }).error;
  return typeof err === 'string' && err.trim() ? err : null;
}

function versionFromResult(res: unknown): string | null {
  if (!res || typeof res !== 'object') return null;
  const obj = res as Record<string, unknown>;
  if (typeof obj.version === 'string') return obj.version;
  const info = obj.updateInfo as { version?: unknown } | undefined;
  return info && typeof info.version === 'string' ? info.version : null;
}

export default function UpdateBanner() {
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [phase, setPhase] = useState<UpdatePhase>('idle');
  const [progress, setProgress] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const phaseRef = useRef<UpdatePhase>('idle');
  const manualRef = useRef(false);

  // "Flowr is up to date" is a confirmation toast, not a state to sit in: auto-hide it after a
  // few seconds (and let a click hide it sooner). Without this it stayed in the sidebar until
  // another check ran — the user reported the popup never disappearing.
  const dismissNotice = () => {
    phaseRef.current = 'idle';
    setPhase('idle');
  };
  useEffect(() => {
    if (phase !== 'up-to-date') return;
    const t = window.setTimeout(() => {
      phaseRef.current = 'idle';
      setPhase('idle');
    }, UPDATED_TOAST_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (!isDesktop()) return;

    const updater = getUpdater();
    if (!updater) return;

    const go = (next: UpdatePhase) => {
      phaseRef.current = next;
      setPhase(next);
    };

    const cleanups: Array<() => void> = [];

    if (updater.onUpdateAvailable) {
      cleanups.push(updater.onUpdateAvailable((info) => {
        if (info && info.version) setUpdateVersion(info.version);
      }));
    }

    if (updater.onDownloadProgress) {
      cleanups.push(updater.onDownloadProgress((p) => {
        const pct = Number(p && p.percent);
        if (Number.isFinite(pct)) setProgress(Math.max(0, Math.min(100, pct)));
        setErrorMessage(null);
        if (phaseRef.current !== 'ready') go('downloading');
      }));
    }

    if (updater.onUpdateDownloaded) {
      cleanups.push(updater.onUpdateDownloaded((info) => {
        if (info && info.version) setUpdateVersion(info.version);
        setProgress(100);
        setErrorMessage(null);
        go('ready');
      }));
    }

    if (updater.onError) {
      cleanups.push(updater.onError((message) => {
        const msg = message || 'Update failed.';
        // Background auto-checks fail quietly (e.g. offline at startup); surface
        // failures for manual checks and in-flight downloads only.
        if (manualRef.current || phaseRef.current === 'downloading') {
          manualRef.current = false;
          setProgress(null);
          setErrorMessage(msg);
          go('error');
        } else {
          console.warn('Update check failed:', msg);
        }
      }));
    }

    // Respect Settings → About: configure the updater and only auto-check when "Install updates
    // automatically" is on (default). Off = check only from the About page.
    const run = async () => {
      try {
        const cfg = await localClient.getConfig({ base: true });
        const auto = cfg?.updates?.auto !== false;
        const channel = cfg?.updates?.channel === 'stable' || cfg?.updates?.channel === 'beta' ? cfg.updates.channel : 'alpha';
        if (typeof updater.configure === 'function') await updater.configure({ auto, channel });
        if (auto && typeof updater.checkForUpdates === 'function') {
          const res = await updater.checkForUpdates();
          const err = errorFromResult(res);
          if (err) console.warn('Automatic update check failed:', err);
        }
      } catch (err) {
        console.warn('Automatic update check failed:', err);
      }
    };
    void run();

    // Manual check from the profile popup. Show real states (checking → downloading →
    // up-to-date / error / ready) instead of guessing "up to date" after a timeout.
    const handleCheckEvent = async () => {
      if (typeof updater.checkForUpdates !== 'function') return;
      manualRef.current = true;
      setUpdateVersion(null);
      setProgress(null);
      setErrorMessage(null);
      go('checking');

      const timeout = window.setTimeout(() => {
        if (phaseRef.current === 'checking') {
          manualRef.current = false;
          setErrorMessage('Timed out checking for updates. Try again.');
          go('error');
        }
      }, 25000);

      try {
        const res = await updater.checkForUpdates();
        const err = errorFromResult(res);
        if (err) {
          setErrorMessage(err);
          go('error');
          return;
        }
        const version = versionFromResult(res);
        if (version) setUpdateVersion(version);
        if (phaseRef.current !== 'downloading' && phaseRef.current !== 'ready') {
          if (version && (res as { version?: unknown } | null)?.version) {
            // The custom macOS updater resolves with { version } only after the
            // zip has been downloaded and validated.
            setProgress(100);
            go('ready');
          } else if (version) {
            // electron-updater result with updateInfo: update exists but was not
            // auto-downloaded (auto-update setting off).
            go('available');
          } else if (res === null || res === undefined) {
            go('up-to-date');
          } else {
            go('available');
          }
        }
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : String(err));
        go('error');
      } finally {
        window.clearTimeout(timeout);
        manualRef.current = false;
      }
    };

    window.addEventListener('flowr:check-updates', handleCheckEvent);

    return () => {
      for (const off of cleanups) {
        try { off(); } catch { /* ignore */ }
      }
      window.removeEventListener('flowr:check-updates', handleCheckEvent);
    };
  }, []);

  const handleRelaunch = async () => {
    if (!isDesktop()) return;
    const updater = getUpdater();
    if (updater && typeof updater.installUpdate === 'function') {
      await updater.installUpdate();
    }
  };

  if (phase === 'idle') {
    return null;
  }

  if (phase === 'checking') {
    return (
      <div className="mx-[10px] w-[calc(100%-20px)] mb-3 select-none flex items-center justify-between rounded-[10px] bg-[var(--bone-10)] p-[4px] pr-2 border border-[var(--bone-3)] text-left shrink-0 animate-fade-in">
        <div className="flex items-center text-left flex-1 min-w-0 gap-2.5 pl-2 pr-1.5 py-1">
          <div className="!w-7 !h-7 rounded-[7px] bg-[var(--bone-15)] flex items-center justify-center shrink-0">
            <RefreshCw className="w-3.5 h-3.5 text-[var(--bone-80)] animate-spin" strokeWidth={2} />
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-[12px] font-semibold text-[var(--bone-100)] truncate tracking-wide leading-tight">
              Checking for updates
            </span>
            <span className="text-[10px] text-[var(--bone-30)] truncate tracking-wide leading-tight">
              Connecting...
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'downloading') {
    const pct = progress !== null ? `${Math.round(progress)}%` : 'Starting...';
    return (
      <div className="mx-[10px] w-[calc(100%-20px)] mb-3 select-none flex items-center justify-between rounded-[10px] bg-[var(--bone-10)] p-[4px] pr-2 border border-[var(--bone-3)] text-left shrink-0 animate-fade-in">
        <div className="flex items-center text-left flex-1 min-w-0 gap-2.5 pl-2 pr-1.5 py-1">
          <div className="!w-7 !h-7 rounded-[7px] bg-[var(--bone-15)] flex items-center justify-center shrink-0">
            <Download className="w-3.5 h-3.5 text-[var(--bone-80)]" strokeWidth={2} />
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-[12px] font-semibold text-[var(--bone-100)] truncate tracking-wide leading-tight">
              Downloading update
            </span>
            <span className="text-[10px] text-[var(--bone-30)] truncate tracking-wide leading-tight">
              {updateVersion ? `v${updateVersion} · ${pct}` : pct}
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'available') {
    return (
      <div className="mx-[10px] w-[calc(100%-20px)] mb-3 select-none flex items-center justify-between rounded-[10px] bg-[var(--bone-10)] p-[4px] pr-2 border border-[var(--bone-3)] text-left shrink-0 animate-fade-in">
        <div className="flex items-center text-left flex-1 min-w-0 gap-2.5 pl-2 pr-1.5 py-1">
          <div className="!w-7 !h-7 rounded-[7px] bg-[var(--bone-15)] flex items-center justify-center shrink-0">
            <Download className="w-3.5 h-3.5 text-[var(--bone-80)]" strokeWidth={2} />
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-[12px] font-semibold text-[var(--bone-100)] truncate tracking-wide leading-tight">
              Update available
            </span>
            <span className="text-[10px] text-[var(--bone-30)] truncate tracking-wide leading-tight">
              {updateVersion ? `v${updateVersion} · open Settings → About to download` : 'Open Settings → About to download'}
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'up-to-date') {
    return (
      <button
        type="button"
        onClick={dismissNotice}
        title="Dismiss"
        className="mx-[10px] w-[calc(100%-20px)] mb-3 select-none flex items-center justify-between rounded-[10px] bg-[var(--bone-10)] p-[4px] pr-2 cursor-pointer border border-[var(--bone-3)] hover:border-[var(--bone-15)] transition-colors text-left shrink-0 animate-fade-in"
      >
        <div className="flex items-center text-left flex-1 min-w-0 gap-2.5 pl-2 pr-1.5 py-1">
          <div className="!w-7 !h-7 rounded-[7px] bg-[var(--tone-green-soft)] border border-[var(--tone-green-border)] flex items-center justify-center shrink-0">
            <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2.5} />
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-[12px] font-semibold text-[var(--bone-100)] truncate tracking-wide leading-tight">
              Flowr is up to date
            </span>
            <span className="text-[10px] text-[var(--bone-30)] truncate tracking-wide leading-tight">
              v{APP_VERSION} · latest
            </span>
          </div>
        </div>
      </button>
    );
  }

  if (phase === 'error') {
    const message = errorMessage || 'Update check failed.';
    return (
      <div
        title={message}
        className="mx-[10px] w-[calc(100%-20px)] mb-3 select-none flex items-center justify-between rounded-[10px] bg-[var(--bone-10)] p-[4px] pr-2 border border-[var(--bone-3)] text-left shrink-0 animate-fade-in"
      >
        <div className="flex items-center text-left flex-1 min-w-0 gap-2.5 pl-2 pr-1.5 py-1">
          <div className="!w-7 !h-7 rounded-[7px] bg-[var(--bone-15)] flex items-center justify-center shrink-0">
            <RefreshCw className="w-3.5 h-3.5 text-[var(--bone-80)]" strokeWidth={2} />
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-[12px] font-semibold text-[var(--bone-100)] truncate tracking-wide leading-tight">
              Update check failed
            </span>
            <span className="text-[10px] text-[var(--bone-30)] truncate tracking-wide leading-tight">
              {message}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // phase === 'ready'
  return (
    <button
      onClick={handleRelaunch}
      className="mx-[10px] w-[calc(100%-20px)] mb-3 select-none flex items-center justify-between rounded-[10px] bg-[var(--bone-10)] p-[4px] pr-2 cursor-pointer border border-[var(--bone-3)] hover:border-[var(--bone-15)] hover:bg-[var(--bone-15)] hover:scale-[1.01] active:scale-[0.99] transition-all duration-200 outline-none group text-left animate-fade-in shrink-0"
    >
      <div className="flex items-center text-left flex-1 min-w-0 gap-2.5 pl-2 pr-1.5 py-1">
        <div className="!w-7 !h-7 rounded-[7px] bg-gradient-to-br from-[var(--bone-15)] to-[var(--bone-6)] flex items-center justify-center shrink-0 overflow-hidden relative">
          <Download className="w-3.5 h-3.5 text-[var(--bone-80)]" strokeWidth={2} />
        </div>
        <div className="flex flex-col min-w-0 flex-1">
          <span className="text-[12px] font-semibold text-[var(--bone-100)] truncate tracking-wide leading-tight">
            Relaunch to update
          </span>
          <span className="text-[10px] text-[var(--bone-30)] truncate tracking-wide leading-tight">
            {updateVersion ? `v${updateVersion}` : 'Update ready'}
          </span>
        </div>
      </div>
      <div className="btn-sidebar-utility rounded-[7px] !w-7 !h-7 flex items-center justify-center text-[var(--bone-70)] group-hover:text-[var(--bone-100)] transition-colors shrink-0">
        <RefreshCw className="w-3.5 h-3.5 transition-transform duration-700 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] group-hover:rotate-[360deg]" strokeWidth={2} />
      </div>
    </button>
  );
}
