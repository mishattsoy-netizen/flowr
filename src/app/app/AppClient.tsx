"use client";

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef } from 'react';
import { flushVaultSync, hydrateFromVault, startVaultEvents, startVaultSync } from '@/data/vaultSync';
import { useStore } from '@/data/store';
import { loadRuntimeSettings, readLastEntity, rememberLastEntity, resolveStartupEntityId } from '@/data/runtimeSettings';
import { getAppearance, loadAppearance, updateAppearance } from '@/data/appearanceSettings';
import { loadNotificationSettings } from '@/data/notificationSettings';
import { NotificationWatchers } from '@/data/notificationWatchers';
import { loadBrowserSearchEngine } from '@/data/browserSearchEngine';
import { zoomForEvent } from '@/lib/zoom';
import { useChatStore } from '@/data/chatStore';
import { FirstRunWizard } from '@/components/onboarding/FirstRunWizard';

// The /app interior is rendered client-only (ssr: false) on purpose.
//
// The server has no access to the user's localStorage, so a server render can
// only ever guess at the user's real state (which page was open, which tabs,
// whether split view was on, what the chat messages were). That guess is
// always wrong for anyone with existing data, producing a frame of incorrect
// UI that then snaps to the correct UI once the client takes over. Every
// "wrong thing flashes on refresh" bug traced back to that frame.
//
// Nothing under /app needs SSR: this route fetches no server-side data. Its
// only server-side work was reading a cookie the client itself had written,
// to guess what the client already knew.
//
// Because the Zustand store's persist adapter reads localStorage
// synchronously, a client-only first render already has the real data
// available — so there is no guess and nothing to snap.
//
// `ssr: false` is only permitted inside a Client Component in the App Router,
// which is the only reason this wrapper file exists.
/**
 * Shown only while the app's JavaScript chunk is downloading, before any app
 * code exists on the page.
 *
 * This deliberately contains ONLY the app's outer frame — a sidebar-width
 * column and a header strip — and no content whatsoever.
 *
 * That is not an oversight. At this point nothing about the user is known:
 * not their open page, tabs, split view, sidebar tree, or content. Anything
 * resembling content here would be a guess, and a wrong guess produces
 * exactly the "wrong UI appears then snaps to the real thing" flash that
 * rendering this route client-only was meant to eliminate. Only draw things
 * that are identical for every user on every page.
 *
 * Do not add skeleton rows, cards, icons, or placeholder text here.
 */
function AppFrameFallback() {
  return (
    <div className="flex flex-col h-screen w-full bg-[var(--app-dark)]">
      {/* Header strip */}
      <div className="w-full shrink-0" style={{ height: 42 }} />
      {/* Sidebar column + main area */}
      <div className="flex-1 flex flex-row min-h-0 w-full">
        <div
          className="h-full shrink-0"
          style={{ width: 'var(--sidebar-w, 280px)' }}
        />
        <div className="flex-1 h-full min-w-0" />
      </div>
    </div>
  );
}

const Shell = dynamic(
  () => import('@/components/layout/Shell').then(m => m.Shell),
  { ssr: false, loading: () => <AppFrameFallback /> },
);

const WorkspaceRouter = dynamic(
  () => import('@/components/WorkspaceRouter').then(m => m.WorkspaceRouter),
  { ssr: false },
);

export function AppClient({ initialEntityId }: { initialEntityId?: string }) {
  const vaultReady = useStore((s) => s.vaultReady);
  const vaultInfo = useStore((s) => s.vaultInfo);

  // The SSE subscription lives in a ref so the first-run wizard can restart it:
  // an EventSource that got a 503 (no vault yet) does not reconnect on its own,
  // so the stream is re-opened once the vault exists.
  const stopEventsRef = useRef<(() => void) | null>(null);

  // Hydrate the store from the vault files, then mirror store edits back to
  // disk (vaultSync) and apply external file changes (SSE).
  useEffect(() => {
    let cancelled = false;
    let stopSync: (() => void) | undefined;
    let stopRemember: (() => void) | undefined;

    (async () => {
      // Settings → Appearance (accent, font, density, reduce motion) applies as soon as config lands.
      void loadAppearance();
      // Settings → Notifications (desktop alerts, task reminders, AI finished) for the watchers below.
      void loadNotificationSettings();
      // Settings → General → Browser search engine: new browser tabs open the matching home page.
      void loadBrowserSearchEngine();
      // The UI store persists to IndexedDB (async): wait for the persisted state to land before
      // hydrating the vault. hydrateFromVault filters recentEntityIds/favoriteIds against the
      // loaded entities — running while those lists were still the defaults overwrote the stored
      // Recents with [] (Dashboard → Recents vanished after an app start / refresh).
      await new Promise<void>((resolve) => {
        if (useStore.persist.hasHydrated()) { resolve(); return; }
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          unsub();
          resolve();
        };
        const unsub = useStore.persist.onFinishHydration(finish);
        // Never block the app on a stuck IndexedDB read.
        setTimeout(finish, 1500);
      });
      try {
        await hydrateFromVault();
      } catch (err) {
        console.error('[vault] hydration failed:', err);
      }
      if (cancelled) return;
      // Settings → General → "When Flowr opens": apply once per page load, after the vault tree exists.
      try {
        const rt = await loadRuntimeSettings();
        const state = useStore.getState();
        const vaultPath = state.vaultInfo?.path;
        if (vaultPath && useStore.getState().vaultInfo?.exists) {
          const valid = new Set<string>(['dashboard', 'chat', 'tracker', 'settings', 'brain', 'routines', 'plugins']);
          for (const e of state.entities) valid.add(e.id);
          const target = resolveStartupEntityId(rt.startupView, readLastEntity(vaultPath), valid);
          if (target && target !== useStore.getState().activeEntityId) useStore.getState().setActiveEntityId(target);
          rememberLastEntity(vaultPath, useStore.getState().activeEntityId);
        }
      } catch (err) {
        console.warn('[settings] startup view not applied:', err);
      }
      if (cancelled) return;
      // Remember the last opened page per vault for the "Last opened note" startup option.
      stopRemember = useStore.subscribe((s, prev) => {
        if (s.activeEntityId === prev.activeEntityId) return;
        if (s.activeEntityId === 'dashboard') return;
        rememberLastEntity(s.vaultInfo?.path, s.activeEntityId);
      });
      stopSync = startVaultSync();
      if (useStore.getState().vaultInfo?.exists) {
        stopEventsRef.current = startVaultEvents({
          onBroken: (message, path) => console.warn(`[vault] broken file ${path}: ${message}`),
          onChatFileEvent: (e) => useChatStore.getState().applyChatFileEvent(e),
        });
      }
    })();

    // Ctrl/Cmd + = − 0: interface zoom shortcuts (Electron zoom factor, same value as the slider).
    const onZoomKey = (e: KeyboardEvent) => {
      const next = zoomForEvent(e, getAppearance().interface_zoom);
      if (next === null) return;
      e.preventDefault();
      if (next !== getAppearance().interface_zoom) void updateAppearance({ interface_zoom: next });
    };
    window.addEventListener('keydown', onZoomKey, { capture: true });

    const onBeforeUnload = () => {
      void flushVaultSync();
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('keydown', onZoomKey, { capture: true });
      stopRemember?.();
      stopSync?.();
      stopEventsRef.current?.();
      stopEventsRef.current = null;
    };
  }, []);

  // First run: no vault on disk yet → wizard covers the empty shell. Once the
  // wizard finishes, re-hydrating flips vault.exists to true and unmounts it.
  const handleVaultReady = useCallback(async () => {
    await hydrateFromVault();
    if (useStore.getState().vaultInfo?.exists) {
      stopEventsRef.current?.();
      stopEventsRef.current = startVaultEvents({
        onBroken: (message, path) => console.warn(`[vault] broken file ${path}: ${message}`),
        onChatFileEvent: (e) => useChatStore.getState().applyChatFileEvent(e),
      });
    }
  }, []);
  const showWizard = vaultReady && vaultInfo !== null && !vaultInfo.exists;

  return (
    <>
      <NotificationWatchers />
      <Shell initialEntityId={initialEntityId}>
        <WorkspaceRouter initialEntityId={initialEntityId} />
      </Shell>
      {showWizard ? <FirstRunWizard onReady={handleVaultReady} /> : null}
    </>
  );
}
