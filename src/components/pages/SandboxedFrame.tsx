'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { vaultClient } from '@/data/vaultClient'
import { widgetDocumentCss } from '@/lib/widgets/style'
import type { WidgetSurface } from '@/lib/widgets/surface'

/**
 * Shared sandboxed renderer for inline chat widgets and interactive pages (Slice 5g.1/5g.2).
 * The iframe runs with `sandbox="allow-scripts"` (NO allow-same-origin): it cannot touch the
 * app DOM, storage or files. CSP blocks all network access; the only channel is the small
 * versioned postMessage bridge (sendPrompt, openLink, page.storage, read-only vault reads).
 *
 * Widget sizing (Visuals v2): height is measured from the `#flowr-root` content wrapper inside the
 * frame — never documentElement.scrollHeight — so setting the iframe height can never feed back into
 * the measurement (the old "widgets grow forever" loop). Height is clamped 48–720px (canvas surfaces
 * are fixed by the caller), debounced and ignores sub-2px jitter. Theme changes update CSS variables
 * in place through postMessage so interactive state survives light/dark switches.
 */

const BRIDGE_VERSION = 2
const MAX_WIDGET_HEIGHT = 720
const MIN_WIDGET_HEIGHT = 48

const BRIDGE_SCRIPT = `<script>
(function(){
  var seq = 0, pending = {};
  function call(kind, payload){
    return new Promise(function(res, rej){
      var id = ++seq;
      pending[id] = { res: res, rej: rej };
      parent.postMessage({ source: 'flowr-page', type: 'bridge', id: id, kind: kind, payload: payload }, '*');
      setTimeout(function(){ if (pending[id]) { delete pending[id]; rej(new Error('bridge timeout')); } }, 8000);
    });
  }
  window.addEventListener('message', function(e){
    var d = e.data;
    if (!d || d.source !== 'flowr-host') return;
    if (d.type === 'theme') {
      try { document.documentElement.setAttribute('data-theme', d.dark ? 'dark' : 'light'); } catch (err) {}
      return;
    }
    if (d.type === 'ping') {
      parent.postMessage({ source: 'flowr-page', type: 'ready' }, '*');
      // Force a fresh size report: a first resize message may have fired before React attached its listener.
      lastH = 0;
      sendSizeNow();
      return;
    }
    if (d.type !== 'bridge-result') return;
    var p = pending[d.id];
    if (!p) return;
    delete pending[d.id];
    if (d.ok) p.res(d.value); else p.rej(new Error(d.error || 'bridge call failed'));
  });
  var lastGesture = 0, lastPromptAt = 0;
  ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'click'].forEach(function(ev){
    try { window.addEventListener(ev, function(e){ if (e && e.isTrusted) lastGesture = Date.now(); }, true); } catch (err) {}
  });
  // sendPrompt only fires from a real user click/key press inside the visual, never on load or a timer.
  window.sendPrompt = function(text){
    var now = Date.now();
    if (!lastGesture || now - lastGesture > 1500) return false;
    if (now - lastPromptAt < 1500) return false;
    lastPromptAt = now;
    parent.postMessage({ source: 'flowr-page', type: 'sendPrompt', text: String(text == null ? '' : text).slice(0, 4000) }, '*');
    return true;
  };
  window.openLink = function(url){
    parent.postMessage({ source: 'flowr-page', type: 'openLink', url: String(url == null ? '' : url) }, '*');
  };
  // Same-page anchor links (masthead nav → #section) must scroll inside the sandboxed
  // srcdoc iframe; letting the browser handle href="#..." navigates about:srcdoc#… and blanks it.
  document.addEventListener('click', function(e){
    var t = e.target;
    var a = t && t.closest ? t.closest('a[href^="#"]') : null;
    if (!a) return;
    var hash = a.getAttribute('href');
    if (!hash || hash === '#') return;
    var el = null;
    try { el = document.getElementById(decodeURIComponent(hash.slice(1))); } catch (err) {}
    if (!el) return;
    e.preventDefault();
    try { el.scrollIntoView({ block: 'start' }); } catch (err) { try { el.scrollIntoView(); } catch (e2) {} }
    try { if (window.history && history.replaceState) history.replaceState(null, '', hash); } catch (err) {}
  }, false);
  var storageApi = {
    get: function(k){ return call('storage.list', null).then(function(all){ return all[String(k)]; }); },
    set: function(k, v){ return call('storage.set', { key: String(k), value: v }); },
    delete: function(k){ return call('storage.delete', { key: String(k) }); },
    list: function(){ return call('storage.list', null); }
  };
  window.page = { storage: storageApi };
  window.widget = { storage: storageApi };
  window.vault = {
    notes: {
      list: function(){ return call('vault.notes.list', null); },
      read: function(id){ return call('vault.notes.read', String(id)); }
    },
    tasks: { list: function(){ return call('vault.tasks.list', null); } },
    search: function(q){ return call('vault.search', String(q == null ? '' : q)); },
    image: function(path){ return call('vault.image', String(path == null ? '' : path)); }
  };
  window.flowrBridgeVersion = ${BRIDGE_VERSION};
  var lastH = 0, sizeTimer = 0;
  function rootEl(){ return document.getElementById('flowr-root') || document.body; }
  function sendSizeNow(){
    try {
      var el = rootEl();
      if (!el) return;
      var h = Math.ceil(el.getBoundingClientRect().height);
      if (!h || Math.abs(h - lastH) < 2) return;
      lastH = h;
      parent.postMessage({ source: 'flowr-page', type: 'resize', height: h }, '*');
    } catch (e) {}
  }
  function sendSize(){ clearTimeout(sizeTimer); sizeTimer = setTimeout(sendSizeNow, 70); }
  function measure(){
    sendSizeNow();
    setTimeout(sendSizeNow, 150);
    if (document.fonts && document.fonts.ready) { try { document.fonts.ready.then(sendSizeNow); } catch (e) {} }
    try {
      Array.prototype.forEach.call(document.images || [], function(img){
        if (!img.complete) img.addEventListener('load', sendSizeNow, { once: true });
      });
    } catch (e) {}
    if (window.ResizeObserver) {
      try {
        var ro = new ResizeObserver(sendSize);
        ro.observe(rootEl());
        if (document.body) ro.observe(document.body);
      } catch (e) {}
    }
  }
  if (document.readyState === 'complete') measure();
  else window.addEventListener('load', measure);
  window.addEventListener('resize', sendSize);
  window.addEventListener('error', function(e){
    parent.postMessage({ source: 'flowr-page', type: 'error', message: String((e && e.message) || 'script error') }, '*');
  });
  parent.postMessage({ source: 'flowr-page', type: 'ready' }, '*');
})();
<\/script>`

const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'">`

/** Wrap widget code / inject CSP + tokens + bridge into a full page document. */
export function buildSrcDoc(
  code: string,
  opts: { mode: 'widget' | 'page'; dark: boolean; tokensCss: string; surface?: WidgetSurface },
): string {
  const themeAttr = `data-theme="${opts.dark ? 'dark' : 'light'}"`
  const head = `${CSP}\n<style id="flowr-tokens">\n${widgetDocumentCss({ tokensCss: opts.tokensCss, mode: opts.mode, surface: opts.surface })}\n</style>\n${BRIDGE_SCRIPT}`
  const trimmed = code.trim()
  if (opts.mode === 'page' && /<html[\s>]/i.test(trimmed)) {
    let out = trimmed.replace(/<meta[^>]+Content-Security-Policy[^>]*>/gi, '')
    const withTheme = out.replace(/<html([^>]*)>/i, (m, attrs: string) => {
      const cleaned = attrs.replace(/\sdata-theme="[^"]*"/gi, '')
      return `<html${cleaned} ${themeAttr}>`
    })
    out = withTheme
    if (/<head[^>]*>/i.test(out)) return out.replace(/<head[^>]*>/i, (m) => `${m}\n${head}`)
    return out.replace(/<html[^>]*>/i, (m) => `${m}\n<head>\n<meta charset="utf-8">\n${head}\n</head>`)
  }
  const body = /^\s*<svg[\s>]/i.test(trimmed)
    ? `<div style="display:block;max-width:100%">${trimmed}</div>`
    : trimmed
  return `<!DOCTYPE html>
<html ${themeAttr}>
<head>
<meta charset="utf-8">
${head}
</head>
<body>
<div id="flowr-root">
${body}
</div>
</body>
</html>`
}

let tokensPromise: Promise<string> | null = null
export function useDesignTokens(): string {
  const [css, setCss] = useState('')
  useEffect(() => {
    if (!tokensPromise) {
      tokensPromise = vaultClient
        .getDesignTokens()
        .then((r) => r.css || '')
        .catch(() => '')
    }
    let alive = true
    void tokensPromise.then((v) => {
      if (alive) setCss(v)
    })
    return () => {
      alive = false
    }
  }, [])
  return css
}

function prefersDark(): boolean {
  try {
    const html = document.documentElement
    const theme = html.getAttribute('data-theme') || html.className
    if (/dark/i.test(theme)) return true
    if (/light/i.test(theme)) return false
    const bg = getComputedStyle(document.body).backgroundColor
    const m = bg.match(/\d+(?:\.\d+)?/g)
    if (m && m.length >= 3) {
      const [r, g, b] = m.map(Number)
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5
    }
  } catch {
    /* default light */
  }
  return false
}

export interface SandboxedFrameProps {
  code: string
  title?: string
  mode: 'widget' | 'page'
  /** Needed for page.storage + vault bridge (pages only). */
  pageId?: string
  /** Widget id — backs window.widget.storage for chat widgets (≤60 KB per widget). */
  widgetId?: string
  /** Chat widgets only: sendPrompt(text) → chat composer/send. */
  onSendPrompt?: (text: string) => void
  className?: string
  /** Widget surface: framed (app card, 12px padding), bare (transparent floating), canvas (fixed stage). */
  surface?: WidgetSurface
  /** Fixed height for canvas surfaces (px). */
  fixedHeight?: number
}

export function SandboxedFrame({
  code,
  title,
  mode,
  pageId,
  widgetId,
  onSendPrompt,
  className,
  surface = 'framed',
  fixedHeight,
}: SandboxedFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const resizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastPromptSentRef = useRef(0)
  const initialDarkRef = useRef<boolean>(prefersDark())
  const [height, setHeight] = useState(mode === 'widget' ? (surface === 'canvas' ? fixedHeight ?? 360 : 96) : 0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)
  const tokensCss = useDesignTokens()
  const [dark, setDark] = useState<boolean>(() => initialDarkRef.current)

  // Track the app's light/dark theme (sent to the frame by postMessage — no reload).
  useEffect(() => {
    const html = document.documentElement
    const obs = new MutationObserver(() => setDark(prefersDark()))
    obs.observe(html, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
    if (document.body) obs.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
    return () => obs.disconnect()
  }, [])

  const srcDoc = useMemo(
    () => buildSrcDoc(code, { mode, dark: initialDarkRef.current, tokensCss, surface }),
    [code, mode, tokensCss, surface],
  )

  // Rebuild when code/surface changes; reset frame state.
  useEffect(() => {
    setReady(false)
    setError(null)
    if (mode === 'widget') setHeight(surface === 'canvas' ? fixedHeight ?? 360 : 96)
  }, [code, mode, surface, fixedHeight])

  // Lazy-mount widgets a bit before they scroll into view.
  useEffect(() => {
    if (mode !== 'widget') {
      setMounted(true)
      return
    }
    if (mounted) return
    const el = containerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setMounted(true)
      return
    }
    let cancelled = false
    const obs = new IntersectionObserver(
      (entries) => {
        if (!cancelled && entries.some((e) => e.isIntersecting)) {
          setMounted(true)
          obs.disconnect()
        }
      },
      { rootMargin: '350px 0px' },
    )
    obs.observe(el)
    // Safety net: never leave a widget stuck on its skeleton if the observer stays silent.
    const fallback = setTimeout(() => {
      if (!cancelled) setMounted(true)
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(fallback)
      obs.disconnect()
    }
  }, [mode, mounted])

  const postTheme = useCallback((isDark: boolean) => {
    try {
      iframeRef.current?.contentWindow?.postMessage({ source: 'flowr-host', type: 'theme', dark: isDark }, '*')
    } catch {
      /* iframe not ready yet — the initial srcDoc already carries the theme */
    }
  }, [])

  // Tell the frame we are listening (covers a ready message sent before React attached its listener).
  const pingFrame = useCallback(() => {
    try {
      iframeRef.current?.contentWindow?.postMessage({ source: 'flowr-host', type: 'ping' }, '*')
    } catch {
      /* iframe not mounted yet */
    }
  }, [])

  useEffect(() => {
    if (!mounted || ready) return
    const timers = [0, 150, 500, 1200].map((ms) => setTimeout(pingFrame, ms))
    return () => timers.forEach(clearTimeout)
  }, [mounted, ready, srcDoc, pingFrame])

  useEffect(() => {
    postTheme(dark)
  }, [dark, ready, postTheme])

  const reply = useCallback((win: MessageEventSource | null, id: unknown, ok: boolean, value?: unknown, err?: string) => {
    try {
      ;(win as Window | null)?.postMessage(
        { source: 'flowr-host', type: 'bridge-result', id, ok, ...(ok ? { value } : { error: err || 'failed' }) },
        '*',
      )
    } catch {
      /* iframe gone */
    }
  }, [])

  const handleBridge = useCallback(
    async (kind: string, payload: unknown): Promise<unknown> => {
      const isStorage = kind.startsWith('storage.')
      const pageStore = mode === 'page' && !!pageId
      const widgetStore = mode === 'widget' && !!widgetId
      if (isStorage && !pageStore && !widgetStore) throw new Error('storage is not available in this visual')
      const stateUrl = pageStore
        ? `/api/vault/pages/${encodeURIComponent(pageId ?? '')}/state`
        : `/api/vault/widgets/${encodeURIComponent(widgetId ?? '')}/state`
      const storageLimit = pageStore ? 90_000 : 60_000
      const loadState = async (): Promise<Record<string, unknown>> => {
        const r = await fetch(stateUrl)
        if (!r.ok) throw new Error('state unavailable')
        const j = (await r.json()) as { state?: Record<string, unknown> }
        return j.state && typeof j.state === 'object' ? j.state : {}
      }
      const saveState = async (state: Record<string, unknown>) => {
        const r = await fetch(stateUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state }),
        })
        if (!r.ok) throw new Error('state save failed')
      }
      if (kind === 'storage.list') return loadState()
      if (kind === 'storage.set') {
        const p = (payload ?? {}) as { key?: unknown; value?: unknown }
        const key = typeof p.key === 'string' ? p.key : ''
        if (!key || key.length > 100) throw new Error('invalid storage key')
        const state = await loadState()
        const next = { ...state, [key]: p.value }
        if (JSON.stringify(next).length > storageLimit) throw new Error(pageStore ? 'page storage limit reached' : 'widget storage limit reached (60 KB)')
        await saveState(next)
        return true
      }
      if (kind === 'storage.delete') {
        const p = (payload ?? {}) as { key?: unknown }
        const key = typeof p.key === 'string' ? p.key : ''
        const state = await loadState()
        delete state[key]
        await saveState(state)
        return true
      }
      if (kind === 'vault.notes.list') {
        const boot = await vaultClient.bootstrap()
        return boot.tree
          .filter((e) => e.kind === 'note' && e.id)
          .map((e) => ({ id: e.id, title: e.title, path: e.path }))
      }
      if (kind === 'vault.notes.read') {
        const id = String(payload ?? '')
        const note = await vaultClient.getNote(id)
        return { id: note.id, title: note.title, path: note.path, markdown: note.markdown ?? '' }
      }
      if (kind === 'vault.tasks.list') {
        const r = await fetch('/api/vault/tasks')
        if (!r.ok) throw new Error('tasks unavailable')
        const j = (await r.json()) as { tasks?: Array<{ id: string; title: string; status?: string; due?: string }> }
        return (j.tasks ?? []).map((t) => ({ id: t.id, title: t.title, status: t.status ?? '', due: t.due ?? '' }))
      }
      if (kind === 'vault.image') {
        const p = String(payload ?? '').trim()
        if (!p) throw new Error('path is required')
        const r = await fetch(`/api/vault/asset?path=${encodeURIComponent(p)}`)
        const j = (await r.json()) as { dataUrl?: string; error?: string }
        if (!r.ok || !j.dataUrl) throw new Error(j.error || 'image unavailable')
        return j.dataUrl
      }
      if (kind === 'vault.search') {
        const q = String(payload ?? '').toLowerCase()
        if (!q) return []
        const boot = await vaultClient.bootstrap()
        return boot.tree
          .filter((e) => e.kind === 'note' && e.id && (e.title.toLowerCase().includes(q) || e.path.toLowerCase().includes(q)))
          .slice(0, 20)
          .map((e) => ({ id: e.id, title: e.title, path: e.path }))
      }
      throw new Error(`unknown bridge call: ${kind}`)
    },
    [mode, pageId, widgetId],
  )

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return
      const d = ev.data as Record<string, unknown> | null
      if (!d || d.source !== 'flowr-page') return
      const type = String(d.type ?? '')
      if (type === 'ready') {
        setReady(true)
        postTheme(dark)
        return
      }
      if (type === 'resize') {
        if (mode === 'widget' && surface !== 'canvas') {
          const h = Number(d.height)
          if (Number.isFinite(h)) {
            const next = Math.min(MAX_WIDGET_HEIGHT, Math.max(MIN_WIDGET_HEIGHT, Math.ceil(h) + 2))
            if (resizeTimer.current) clearTimeout(resizeTimer.current)
            resizeTimer.current = setTimeout(() => {
              // Only ever grow by what the content wrapper reported; a fixed height never feeds back in.
              setHeight((prev) => (Math.abs(prev - next) < 2 ? prev : next))
            }, 60)
          }
        }
        return
      }
      if (type === 'error') {
        setError(String(d.message ?? 'script error').slice(0, 200))
        return
      }
      if (type === 'sendPrompt') {
        const text = typeof d.text === 'string' ? d.text.trim().slice(0, 4000) : ''
        const now = Date.now()
        if (text && onSendPrompt && now - lastPromptSentRef.current >= 1200) {
          lastPromptSentRef.current = now
          onSendPrompt(text)
        }
        return
      }
      if (type === 'openLink') {
        const raw = typeof d.url === 'string' ? d.url : ''
        try {
          const u = new URL(raw)
          if (u.protocol !== 'http:' && u.protocol !== 'https:') return
          if (window.confirm(`Open ${u.href} in a new tab?`)) window.open(u.href, '_blank', 'noopener,noreferrer')
        } catch {
          /* invalid url ignored */
        }
        return
      }
      if (type === 'bridge') {
        const id = d.id
        const kind = String(d.kind ?? '')
        void handleBridge(kind, d.payload)
          .then((value) => reply(ev.source, id, true, value))
          .catch((e) => reply(ev.source, id, false, undefined, e instanceof Error ? e.message : String(e)))
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [dark, handleBridge, mode, surface, onSendPrompt, postTheme, reply])

  if (mode === 'page') {
    if (error) {
      return (
        <div className={cn('rounded-[10px] border border-[var(--bone-15)] bg-[var(--bone-5)] px-3 py-2.5 text-[12.5px] text-[var(--bone-60)]', className)}>
          Page unavailable{title ? ` (${title})` : ''} — {error}
        </div>
      )
    }
    return (
      <div className={cn('flex h-full w-full flex-1 flex-col overflow-hidden', className)}>
        <iframe
          key={tokensCss ? 'tokens-ready' : 'tokens-boot'}
          ref={iframeRef}
          title={title || 'Interactive page'}
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          referrerPolicy="no-referrer"
          onLoad={() => {
            postTheme(dark)
            pingFrame()
          }}
          className="h-full min-h-[420px] w-full flex-1 border-0 bg-transparent"
        />
      </div>
    )
  }

  const isCanvas = surface === 'canvas'
  const stageHeight = isCanvas ? fixedHeight ?? 360 : Math.min(MAX_WIDGET_HEIGHT, height)

  if (error) {
    return (
      <div
        className={cn(
          'flex w-full items-start gap-2 text-[12px] leading-relaxed text-[var(--bone-60)]',
          surface === 'framed' ? 'rounded-[14px] border border-[var(--bone-10)] bg-[var(--bone-5)] px-3 py-3' : 'px-3 py-2',
          className,
        )}
      >
        <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--bone-35)]" aria-hidden />
        <span>
          This visual could not be displayed
          <span className="text-[var(--bone-35)]"> — {error}</span>
        </span>
      </div>
    )
  }

  const shellClass =
    surface === 'bare'
      ? 'relative w-full overflow-hidden bg-transparent'
      : surface === 'canvas'
        ? 'relative w-full overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)]'
        : 'relative w-full overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)]'

  return (
    <div ref={containerRef} className={cn(shellClass, className)} style={{ height: stageHeight }}>
      {!ready ? (
        <div className="absolute inset-0 flex flex-col gap-2 px-3.5 py-3" aria-hidden>
          <div className="h-3 w-1/3 animate-pulse rounded bg-[var(--bone-10)]" />
          <div className="h-16 w-full animate-pulse rounded-[8px] bg-[var(--bone-5)]" />
        </div>
      ) : null}
      {mounted ? (
        <div style={{ height: stageHeight, overflow: 'hidden' }}>
          <iframe
            ref={iframeRef}
            title={title || 'Widget'}
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            referrerPolicy="no-referrer"
            onLoad={() => {
              postTheme(dark)
              pingFrame()
            }}
            className={cn('block border-0 bg-transparent transition-opacity duration-150', ready ? 'opacity-100' : 'opacity-0')}
            style={{ height: stageHeight, width: '100%' }}
          />
        </div>
      ) : null}
    </div>
  )
}
