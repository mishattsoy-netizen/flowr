"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCw, X, ExternalLink, Globe, AlertTriangle, Shield, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/layout/Tooltip';
import { normalizeAddress, prettyUrl, isWebUrl, isSearchEngine, type SearchEngineId } from '@/lib/browser/address';
import { useBrowserTabsStore } from '@/data/browserTabsStore';

/**
 * Browser pane (Slice 5l.6) — user-only webview, no agent control yet.
 * Electron: real <webview> (webviewTag enabled in electron/main.js, partition persist:flowr-browser).
 * Plain web/dev: sandboxed <iframe> fallback (many sites refuse to be framed there).
 */

const STORAGE_KEY = 'flowr.browser.url';
const PRIVATE_KEY = 'flowr.browser.private';
const DEFAULT_URL = 'https://duckduckgo.com/';
/** Persistent session for normal browsing, in-memory session for Safe browsing (no saved logins). */
const PARTITION_PERSISTENT = 'persist:flowr-browser';
const PARTITION_PRIVATE = 'flowr-browser-private';

/** Module-level memory so switching columns/entities keeps the page for this app run. */
let rememberedUrl = '';

/** Last URL shown in the embedded browser (used for the chat's view-context row). */
export function getBrowserUrl(): string {
  return rememberedUrl || 'about:blank';
}
/** The Electron webview tag is not in the JSX typings; this is the slice of its API we use. */
type FlowrWebview = HTMLElement & {
  src?: string;
  loadURL: (url: string) => Promise<void> | void;
  getURL: () => string;
  reload: () => void;
  stop: () => void;
  canGoBack: () => boolean;
  goBack: () => void;
  canGoForward: () => boolean;
  goForward: () => void;
  getTitle?: () => string;
};

function initialUrl(preferred?: string): string {
  if (preferred && isWebUrl(preferred)) return preferred
  if (rememberedUrl) return rememberedUrl;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && isWebUrl(saved)) return saved;
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_URL;
}

export function BrowserPane({
  url,
  onUrlChange,
  onTitleChange,
}: {
  url?: string;
  onUrlChange?: (url: string) => void;
  onTitleChange?: (title: string) => void;
} = {}) {
  const [start] = useState(() => initialUrl(url));
  const [input, setInput] = useState(() => prettyUrl(start));
  const [current, setCurrent] = useState(start);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<{ code: number; desc: string; url: string } | null>(null);
  const [history, setHistory] = useState({ back: false, forward: false })
  const [frameTick, setFrameTick] = useState(0);
  const [isElectron] = useState(
    () => typeof window !== 'undefined' && !!(window as unknown as { flowrDesktop?: unknown }).flowrDesktop,
  );
  const [privateMode, setPrivateMode] = useState(() => {
    try {
      return window.localStorage.getItem(PRIVATE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [engine, setEngine] = useState<SearchEngineId>('duckduckgo');
  const currentRef = useRef(start);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FlowrWebview | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onUrlChangeRef = useRef(onUrlChange);
  const onTitleChangeRef = useRef(onTitleChange);
  useEffect(() => {
    onUrlChangeRef.current = onUrlChange;
    onTitleChangeRef.current = onTitleChange;
  }, [onUrlChange, onTitleChange]);
  useEffect(() => {
    onUrlChangeRef.current?.(start);
  }, [start]);

  // Search engine choice comes from Settings → General (flowr.yaml ui.browser.search_engine).
  useEffect(() => {
    let alive = true;
    void fetch('/api/local/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ui?: { browser?: { search_engine?: unknown } } } | null) => {
        const se = d?.ui?.browser?.search_engine;
        if (alive && isSearchEngine(se)) setEngine(se);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    currentRef.current = current;
  }, [current]);

  const syncHistory = useCallback(() => {
    const v = viewRef.current;
    if (!v) return;
    try {
      setHistory({ back: v.canGoBack(), forward: v.canGoForward() });
    } catch {
      /* webview not attached yet */
    }
  }, []);

  const remember = useCallback((url: string) => {
    if (!isWebUrl(url)) return;
    rememberedUrl = url;
    setCurrent(url);
    setInput(prettyUrl(url));
    onUrlChangeRef.current?.(url);
    try {
      window.localStorage.setItem(STORAGE_KEY, url);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const navigate = useCallback(
    (raw: string) => {
      const next = normalizeAddress(raw, engine);
      if (!next || !isWebUrl(next)) return;
      setFailed(null);
      setLoading(true);
      // Navigating to a new address: drop the old page title until the new page reports one,
      // so the tab falls back to the URL instead of showing the previous page's name.
      onTitleChangeRef.current?.('');
      remember(next);
      const v = viewRef.current;
      if (v && typeof v.loadURL === 'function') {
        void v.loadURL(next);
      } else if (v) {
        v.src = next;
      } else if (!isElectron) {
        // iframe fallback sets src through React state below
        setCurrent(next);
      }
    },
    [isElectron, remember, engine],
  );

  // Mount the webview (Electron only). Recreated only when the pane remounts.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!isElectron) return;
    if (viewRef.current) return;

    const v = document.createElement('webview') as FlowrWebview;
    v.setAttribute('partition', privateMode ? PARTITION_PRIVATE : PARTITION_PERSISTENT);
    v.setAttribute('allowpopups', 'false');
    const target = currentRef.current || start;
    setLoading(true);
    v.src = target;
    v.style.width = '100%';
    v.style.height = '100%';
    v.style.border = '0';
    v.style.display = 'flex';
    v.style.background = '#fff';

    const onStart = () => {
      setLoading(true);
      setFailed(null);
    };
    const onStop = () => {
      setLoading(false);
      syncHistory();
      try {
        const title = typeof v.getTitle === 'function' ? v.getTitle() : '';
        if (title) onTitleChangeRef.current?.(title);
      } catch {
        /* webview not ready */
      }
    };
    const onNavigate = (e: Event) => {
      const url = (e as Event & { url?: string }).url || (typeof v.getURL === 'function' ? v.getURL() : '');
      if (url && isWebUrl(url)) remember(url);
      setFailed(null);
      syncHistory();
    };
    const onTitle = (e: Event) => {
      const title = (e as Event & { title?: string }).title || '';
      if (typeof title === 'string') onTitleChangeRef.current?.(title);
    };
    const onFail = (e: Event) => {
      const ev = e as Event & { errorCode?: number; errorDescription?: string; validatedURL?: string; isMainFrame?: boolean };
      // -3 = aborted (a new navigation superseded this one) — not an error worth showing.
      if (ev.isMainFrame === false || ev.errorCode === -3) return;
      const url = ev.validatedURL || currentRef.current;
      setLoading(false);
      setFailed({ code: ev.errorCode ?? 0, desc: ev.errorDescription || 'The page could not be loaded.', url });
    };

    v.addEventListener('did-start-loading', onStart);
    v.addEventListener('did-stop-loading', onStop);
    v.addEventListener('did-navigate', onNavigate);
    v.addEventListener('did-navigate-in-page', onNavigate);
    v.addEventListener('did-fail-load', onFail);
    v.addEventListener('page-title-updated', onTitle);
    host.appendChild(v);
    viewRef.current = v;
    syncHistory();
    return () => {
      v.removeEventListener('did-start-loading', onStart);
      v.removeEventListener('did-stop-loading', onStop);
      v.removeEventListener('did-navigate', onNavigate);
      v.removeEventListener('did-navigate-in-page', onNavigate);
      v.removeEventListener('did-fail-load', onFail);
      v.removeEventListener('page-title-updated', onTitle);
      try {
        host.removeChild(v);
      } catch {
        /* already gone */
      }
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isElectron, privateMode]);

  const submit = () => {
    navigate(inputRef.current?.value ?? input);
  };

  const reloadOrStop = () => {
    const v = viewRef.current;
    if (v && typeof v.reload === 'function') {
      if (loading) v.stop();
      else v.reload();
      return;
    }
    // iframe fallback: remount it by bumping the key.
    if (!isElectron) {
      setLoading(true);
      setFailed(null);
      setFrameTick((t) => t + 1);
    }
  };

  const goBack = () => {
    const v = viewRef.current;
    if (v && v.canGoBack()) v.goBack();
  };
  const goForward = () => {
    const v = viewRef.current;
    if (v && v.canGoForward()) v.goForward();
  };

  const openExternal = () => {
    window.open(currentRef.current, '_blank', 'noopener,noreferrer');
  };

  const togglePrivate = () => {
    setPrivateMode((v) => {
      const next = !v;
      try {
        window.localStorage.setItem(PRIVATE_KEY, next ? '1' : '0');
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  };

  const iconBtn =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] disabled:pointer-events-none disabled:opacity-30';

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--app-background)]">
      {/* Toolbar: back / forward / reload · address · open externally */}
      <div className="flex h-[38px] shrink-0 items-center gap-1 border-b border-[var(--bone-10)] px-2">
        <Tooltip content="Back">
          <button type="button" aria-label="Back" className={iconBtn} disabled={!history.back} onClick={goBack}>
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
          </button>
        </Tooltip>
        <Tooltip content="Forward">
          <button type="button" aria-label="Forward" className={iconBtn} disabled={!history.forward} onClick={goForward}>
            <ArrowRight className="h-4 w-4" strokeWidth={2} />
          </button>
        </Tooltip>
        <Tooltip content={loading ? 'Stop loading' : 'Reload'}>
          <button type="button" aria-label={loading ? 'Stop loading' : 'Reload'} className={iconBtn} onClick={reloadOrStop}>
            {loading ? <X className="h-4 w-4" strokeWidth={2} /> : <RotateCw className="h-4 w-4" strokeWidth={2} />}
          </button>
        </Tooltip>
        <div className="relative mx-1 min-w-0 flex-1">
          <Globe className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bone-35)]" strokeWidth={2} />
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setInput(prettyUrl(current));
                e.currentTarget.blur();
              }
            }}
            placeholder="Enter a URL or search…"
            aria-label="Address"
            spellCheck={false}
            autoComplete="off"
            className="h-7 w-full rounded-[8px] border border-[var(--bone-10)] bg-[var(--bone-5)] pl-8 pr-2.5 text-[12.5px] text-[var(--bone-90)] outline-none transition-colors placeholder:text-[var(--bone-35)] focus:border-[var(--brand-blue)]"
          />
        </div>
        <Tooltip
          content={
            !isElectron
              ? 'Safe browsing needs the desktop app'
              : privateMode
                ? 'Safe browsing is on — no saved logins'
                : 'Safe browsing — a private session with no saved logins'
          }
        >
          <button
            type="button"
            aria-label="Safe browsing"
            aria-pressed={privateMode}
            disabled={!isElectron}
            onClick={togglePrivate}
            className={cn(
              iconBtn,
              privateMode &&
                'bg-[color-mix(in_srgb,var(--brand-blue)_16%,transparent)] text-[var(--brand-blue)] hover:bg-[color-mix(in_srgb,var(--brand-blue)_24%,transparent)] hover:text-[var(--brand-blue)]',
            )}
          >
            {privateMode ? (
              <ShieldCheck className="h-4 w-4" strokeWidth={2} />
            ) : (
              <Shield className="h-4 w-4" strokeWidth={2} />
            )}
          </button>
        </Tooltip>
        <Tooltip content="Open in system browser">
          <button type="button" aria-label="Open in system browser" className={iconBtn} onClick={openExternal}>
            <ExternalLink className="h-4 w-4" strokeWidth={2} />
          </button>
        </Tooltip>
      </div>

      {/* Content */}
      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} className={cn('absolute inset-0 flex', !isElectron && 'hidden')} data-browser-webview />
        {!isElectron ? (
          <iframe
            key={`${current}#${frameTick}`}
            title="Browser"
            src={current}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            onLoad={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setFailed({ code: 0, desc: 'This site refused to load inside the app preview.', url: current });
            }}
            className="absolute inset-0 h-full w-full border-0 bg-white"
          />
        ) : null}

        {failed ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--app-background)] p-6">
            <div className="flex max-w-[360px] flex-col items-center gap-3 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-[color-mix(in_srgb,var(--brand-red,#e5484d)_14%,transparent)] text-[var(--brand-red,#e5484d)]">
                <AlertTriangle className="h-5 w-5" strokeWidth={2} />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-[var(--bone-100)]">This page didn’t load</h2>
                <p className="mt-1 text-[13px] leading-[1.5] text-[var(--bone-55)]">
                  {failed.desc}
                  {failed.code ? ` (error ${failed.code})` : ''}
                </p>
                <p className="mt-1 truncate text-[12px] text-[var(--bone-35)]">{prettyUrl(failed.url)}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate(failed.url)}
                  className="btn-pop flex h-8 items-center rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110"
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={openExternal}
                  className="flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-[12.5px] font-medium text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
                  Open in system browser
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {!isElectron ? (
        <p className="shrink-0 border-t border-[var(--bone-10)] px-3 py-1.5 text-[11.5px] text-[var(--bone-35)]">
          App preview — use the external button if a site blocks embedding.
        </p>
      ) : null}

      {/* Keep input in sync when a page navigates itself (e.g. redirect after search) */}
      <span className={cn('hidden')} aria-hidden data-browser-current={current} />
    </div>
  );
}

/** Workspace browser column: one BrowserPane per open browser tab (inactive tabs stay mounted). */
export function BrowserWorkspace() {
  const tabs = useBrowserTabsStore((s) => s.tabs);
  const activeId = useBrowserTabsStore((s) => s.activeId);

  useEffect(() => {
    const s = useBrowserTabsStore.getState();
    s.hydrate();
    if (useBrowserTabsStore.getState().tabs.length === 0) s.openTab();
  }, []);

  useEffect(() => {
    const s = useBrowserTabsStore.getState();
    if (s.tabs.length > 0 && (!s.activeId || !s.tabs.some((t) => t.id === s.activeId))) {
      s.activate(s.tabs[0].id);
    }
  }, [tabs, activeId]);

  if (!tabs.length) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center text-[12.5px] text-[var(--bone-35)]">
        Opening browser…
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={cn('min-h-0 min-w-0 flex-1', tab.id === activeId ? 'flex' : 'hidden')}
        >
          <BrowserPane
            url={tab.url}
            onUrlChange={(url) => useBrowserTabsStore.getState().updateTab(tab.id, { url })}
            onTitleChange={(title) => useBrowserTabsStore.getState().updateTab(tab.id, { title })}
          />
        </div>
      ))}
    </div>
  );
}

export default BrowserPane;
