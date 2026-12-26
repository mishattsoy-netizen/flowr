'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { vaultClient } from '@/data/vaultClient'

/**
 * Shared sandboxed renderer for inline chat widgets and interactive pages (Slice 5g.1/5g.2).
 * The iframe runs with `sandbox="allow-scripts"` (NO allow-same-origin): it cannot touch the
 * app DOM, storage or files. CSP blocks all network access; the only channel is the small
 * versioned postMessage bridge (sendPrompt, openLink, page.storage, read-only vault reads).
 */

const BRIDGE_VERSION = 1
const MAX_WIDGET_HEIGHT = 720
const MIN_WIDGET_HEIGHT = 64

const LIGHT_VARS: Record<string, string> = {
  '--text-primary': '#141414',
  '--text-secondary': '#4a4a4a',
  '--text-muted': '#7a7a7a',
  '--surface': '#ffffff',
  '--surface-2': '#f4f4f4',
  '--border': '#e4e4e4',
  '--accent': '#2563eb',
  '--danger': '#d93025',
  '--success': '#188038',
  '--warning': '#b06000',
  '--radius': '10px',
  '--font-sans': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  '--font-mono': 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
}

const DARK_VARS: Record<string, string> = {
  '--text-primary': '#f2f2f2',
  '--text-secondary': '#c8c8c8',
  '--text-muted': '#9a9a9a',
  '--surface': '#1b1b1b',
  '--surface-2': '#252525',
  '--border': '#383838',
  '--accent': '#6aa4ff',
  '--danger': '#ff6b6b',
  '--success': '#4ade80',
  '--warning': '#fbbf24',
  '--radius': '10px',
  '--font-sans': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  '--font-mono': 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
}

/** Defaults injected for chat widgets: the frame draws the card, so the widget body is padded and flat. */
const WIDGET_CSS = `
html { background: transparent; }
body { padding: 12px 14px 14px; overflow-x: hidden; font-size: 13px; line-height: 1.45; }
h1, h2, h3, h4 { margin: 0 0 6px; font-weight: 500; line-height: 1.25; letter-spacing: -0.01em; }
h1 { font-size: 15px; } h2 { font-size: 14px; } h3 { font-size: 13px; } h4 { font-size: 12px; }
p { margin: 0 0 8px; } p:last-child { margin-bottom: 0; }
small, .muted { color: var(--text-muted); font-size: 11.5px; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { padding: 5px 8px; border-bottom: 1px solid var(--border); text-align: left; }
th { color: var(--text-muted); font-weight: 500; font-size: 11px; }
button, input, select, textarea { font: inherit; color: inherit; }
button { cursor: pointer; background: var(--surface-2); border: 1px solid var(--border); border-radius: calc(var(--radius) - 3px); padding: 4px 9px; font-size: 12px; }
button:hover { border-color: var(--text-muted); }
input, select, textarea { background: var(--surface-2); border: 1px solid var(--border); border-radius: calc(var(--radius) - 3px); padding: 4px 8px; font-size: 12px; }
svg { max-width: 100%; height: auto; display: block; margin: 0 auto; }
* { scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: var(--border); border-radius: 8px; }
::-webkit-scrollbar-track { background: transparent; }
`.trim()

function baseCss(dark: boolean, tokensCss: string, mode: 'widget' | 'page'): string {
  const vars = dark ? DARK_VARS : LIGHT_VARS
  const rootVars = Object.entries(vars)
    .map(([k, v]) => `${k}: ${v};`)
    .join(' ')
  return `
:root { ${rootVars} color-scheme: ${dark ? 'dark' : 'light'}; }
html, body { margin: 0; padding: 0; background: transparent; }
body { font-family: var(--font-sans); color: var(--text-primary); font-size: 14px; line-height: 1.5; -webkit-font-smoothing: antialiased; }
*, *::before, *::after { box-sizing: border-box; }
svg { max-width: 100%; }
button, input, select, textarea { font: inherit; color: inherit; }
${tokensCss}
${mode === 'widget' ? WIDGET_CSS : ''}
`.trim()
}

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
    if (!d || d.source !== 'flowr-host' || d.type !== 'bridge-result') return;
    var p = pending[d.id];
    if (!p) return;
    delete pending[d.id];
    if (d.ok) p.res(d.value); else p.rej(new Error(d.error || 'bridge call failed'));
  });
  window.sendPrompt = function(text){
    parent.postMessage({ source: 'flowr-page', type: 'sendPrompt', text: String(text == null ? '' : text).slice(0, 4000) }, '*');
  };
  window.openLink = function(url){
    parent.postMessage({ source: 'flowr-page', type: 'openLink', url: String(url == null ? '' : url) }, '*');
  };
  window.page = {
    storage: {
      get: function(k){ return call('storage.list', null).then(function(all){ return all[String(k)]; }); },
      set: function(k, v){ return call('storage.set', { key: String(k), value: v }); },
      delete: function(k){ return call('storage.delete', { key: String(k) }); },
      list: function(){ return call('storage.list', null); }
    }
  };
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
  function sendSizeNow(){
    try {
      var h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
      if (Math.abs(h - lastH) < 2) return;
      lastH = h;
      parent.postMessage({ source: 'flowr-page', type: 'resize', height: h }, '*');
    } catch (e) {}
  }
  function sendSize(){ clearTimeout(sizeTimer); sizeTimer = setTimeout(sendSizeNow, 70); }
  window.addEventListener('load', function(){
    sendSizeNow();
    setTimeout(sendSizeNow, 120);
    if (document.fonts && document.fonts.ready) { try { document.fonts.ready.then(sendSizeNow); } catch (e) {} }
    if (window.ResizeObserver) {
      try {
        var ro = new ResizeObserver(sendSize);
        ro.observe(document.documentElement);
        if (document.body) ro.observe(document.body);
      } catch (e) {}
    }
  });
  window.addEventListener('resize', sendSize);
  window.addEventListener('error', function(e){
    parent.postMessage({ source: 'flowr-page', type: 'error', message: String((e && e.message) || 'script error') }, '*');
  });
  parent.postMessage({ source: 'flowr-page', type: 'ready' }, '*');
})();
<\/script>`

const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'">`

/** Wrap widget code / inject CSP + tokens + bridge into a full page document. */
export function buildSrcDoc(code: string, opts: { mode: 'widget' | 'page'; dark: boolean; tokensCss: string }): string {
  const head = `${CSP}\n<style id="flowr-tokens">\n${baseCss(opts.dark, opts.tokensCss, opts.mode)}\n</style>\n${BRIDGE_SCRIPT}`
  const trimmed = code.trim()
  if (opts.mode === 'page' && /<html[\s>]/i.test(trimmed)) {
    let out = trimmed.replace(/<meta[^>]+Content-Security-Policy[^>]*>/gi, '')
    if (/<head[^>]*>/i.test(out)) return out.replace(/<head[^>]*>/i, (m) => `${m}\n${head}`)
    return out.replace(/<html[^>]*>/i, (m) => `${m}\n<head>\n<meta charset="utf-8">\n${head}\n</head>`)
  }
  const body = /^\s*<svg[\s>]/i.test(trimmed) ? `<div style="display:inline-block;max-width:100%">${trimmed}</div>` : trimmed
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
${head}
</head>
<body>
${body}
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
  /** Chat widgets only: sendPrompt(text) → chat composer/send. */
  onSendPrompt?: (text: string) => void
  className?: string
}

export function SandboxedFrame({ code, title, mode, pageId, onSendPrompt, className }: SandboxedFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(mode === 'widget' ? 96 : 0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const resizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tokensCss = useDesignTokens()
  // Track the app's light/dark theme so widgets re-render with matching tokens.
  const [dark, setDark] = useState<boolean>(() => prefersDark())
  useEffect(() => {
    const html = document.documentElement
    const obs = new MutationObserver(() => setDark(prefersDark()))
    obs.observe(html, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
    if (document.body) obs.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
    return () => obs.disconnect()
  }, [])
  const srcDoc = useMemo(() => buildSrcDoc(code, { mode, dark, tokensCss }), [code, mode, dark, tokensCss])
  useEffect(() => {
    setReady(false)
    setError(null)
    if (mode === 'widget') setHeight(96)
  }, [code, mode])

  const reply = useCallback((win: MessageEventSource | null, id: unknown, ok: boolean, value?: unknown, err?: string) => {
    try {
      ;(win as Window | null)?.postMessage({ source: 'flowr-host', type: 'bridge-result', id, ok, ...(ok ? { value } : { error: err || 'failed' }) }, '*')
    } catch {
      /* iframe gone */
    }
  }, [])

  const handleBridge = useCallback(
    async (kind: string, payload: unknown): Promise<unknown> => {
      const pageOnly = kind.startsWith('storage.')
      if (pageOnly && (mode !== 'page' || !pageId)) throw new Error('not available in chat widgets')
      const pid = pageId ? encodeURIComponent(pageId) : ''
      const stateUrl = `/api/vault/pages/${pid}/state`
      const loadState = async (): Promise<Record<string, unknown>> => {
        const r = await fetch(stateUrl)
        if (!r.ok) throw new Error('state unavailable')
        const j = (await r.json()) as { state?: Record<string, unknown> }
        return j.state && typeof j.state === 'object' ? j.state : {}
      }
      const saveState = async (state: Record<string, unknown>) => {
        const r = await fetch(stateUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state }) })
        if (!r.ok) throw new Error('state save failed')
      }
      if (kind === 'storage.list') return loadState()
      if (kind === 'storage.set') {
        const p = (payload ?? {}) as { key?: unknown; value?: unknown }
        const key = typeof p.key === 'string' ? p.key : ''
        if (!key || key.length > 100) throw new Error('invalid storage key')
        const state = await loadState()
        const next = { ...state, [key]: p.value }
        if (JSON.stringify(next).length > 90_000) throw new Error('page storage limit reached')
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
    [mode, pageId],
  )

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return
      const d = ev.data as Record<string, unknown> | null
      if (!d || d.source !== 'flowr-page') return
      const type = String(d.type ?? '')
      if (type === 'ready') {
        setReady(true)
        return
      }
      if (type === 'resize') {
        if (mode === 'widget') {
          const h = Number(d.height)
          if (Number.isFinite(h)) {
            const next = Math.min(MAX_WIDGET_HEIGHT, Math.max(MIN_WIDGET_HEIGHT, Math.ceil(h) + 2))
            if (resizeTimer.current) clearTimeout(resizeTimer.current)
            resizeTimer.current = setTimeout(() => setHeight((prev) => (Math.abs(prev - next) < 2 ? prev : next)), 60)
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
        if (text && onSendPrompt) onSendPrompt(text)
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
  }, [handleBridge, mode, onSendPrompt, reply])

  if (error) {
    return (
      <div
        className={cn(
          mode === 'widget'
            ? 'flex w-full items-start gap-2 rounded-[12px] border border-[var(--bone-10)] bg-[var(--bone-5)] px-3 py-3 text-[12px] leading-relaxed text-[var(--bone-55)]'
            : 'rounded-[10px] border border-[var(--bone-15)] bg-[var(--bone-5)] px-3 py-2.5 text-[12.5px] text-[var(--bone-60)]',
          className,
        )}
      >
        {mode === 'widget' ? <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--bone-35)]" aria-hidden /> : null}
        <span>
          {mode === 'widget' ? 'This visual could not be displayed' : `Page unavailable${title ? ` (${title})` : ''}`}
          <span className="text-[var(--bone-40)]"> — {error}</span>
        </span>
      </div>
    )
  }

  if (mode === 'widget') {
    return (
      <div className={cn('relative w-full overflow-hidden bg-transparent', className)} style={{ height }}>
        {!ready ? (
          <div className="absolute inset-0 flex flex-col gap-2 px-3.5 py-3" aria-hidden>
            <div className="h-3 w-1/3 animate-pulse rounded bg-[var(--bone-8)]" />
            <div className="h-16 w-full animate-pulse rounded-[8px] bg-[var(--bone-5)]" />
          </div>
        ) : null}
        <iframe
          ref={iframeRef}
          title={title || 'Widget'}
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          referrerPolicy="no-referrer"
          className={cn('block w-full border-0 bg-transparent transition-opacity duration-150', ready ? 'opacity-100' : 'opacity-0')}
          style={{ height }}
        />
      </div>
    )
  }

  return (
    <div className={cn('flex h-full w-full flex-1 flex-col overflow-hidden', className)}>
      <iframe
        ref={iframeRef}
        title={title || 'Interactive page'}
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        referrerPolicy="no-referrer"
        className="h-full min-h-[420px] w-full flex-1 border-0 bg-transparent"
      />
    </div>
  )
}
