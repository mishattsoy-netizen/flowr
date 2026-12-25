'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Minus, Plus } from 'lucide-react'

/**
 * In-pane PDF preview rendered with pdf.js on canvases (no native plugin): works identically in
 * the browser and in Electron, where Chromium's built-in PDF viewer inside an iframe stays blank.
 * Continuous scroll, fit-width base scale, zoom controls, page count.
 */

type PdfJsModule = {
  GlobalWorkerOptions: { workerSrc: string }
  getDocument: (src: Record<string, unknown>) => { promise: Promise<PdfDoc>; destroy?: () => Promise<void> }
}
type PdfPage = {
  getViewport: (p: { scale: number }) => { width: number; height: number }
  render: (p: Record<string, unknown>) => { promise: Promise<void>; cancel?: () => void }
  cleanup?: () => void
}
type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy: () => Promise<void> }

let pdfjsPromise: Promise<PdfJsModule> | null = null
function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import(/* webpackIgnore: true */ '/pdfjs/pdf.mjs' as string).then((m: unknown) => {
      const mod = m as PdfJsModule
      mod.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs'
      return mod
    })
  }
  return pdfjsPromise
}

export function PdfPreview({ url, name }: { url: string; name: string }) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const docRef = useRef<PdfDoc | null>(null)
  const renderToken = useRef(0)
  const [numPages, setNumPages] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [width, setWidth] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  // Track the available width so pages fit the pane.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => setWidth(Math.max(200, el.clientWidth - 32))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Load the document once per url.
  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    setNumPages(0)
    void (async () => {
      try {
        const pdfjs = await loadPdfJs()
        const res = await fetch(url)
        if (!res.ok) throw new Error(`Could not read the file (${res.status}).`)
        const data = await res.arrayBuffer()
        const doc = await pdfjs.getDocument({
          data,
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
        }).promise
        if (!alive) {
          void doc.destroy().catch(() => {})
          return
        }
        docRef.current = doc
        setNumPages(doc.numPages)
        setLoading(false)
      } catch (err) {
        if (!alive) return
        setLoading(false)
        setError(err instanceof Error ? err.message : 'Could not preview this PDF.')
      }
    })()
    return () => {
      alive = false
      const doc = docRef.current
      docRef.current = null
      if (doc) void doc.destroy().catch(() => {})
    }
  }, [url])

  // Render all pages into canvases whenever the doc, zoom or width changes.
  const renderPages = useCallback(async () => {
    const doc = docRef.current
    const host = hostRef.current
    if (!doc || !host || width <= 0 || numPages <= 0) return
    const token = ++renderToken.current
    const dpr = Math.min(2.5, window.devicePixelRatio || 1)
    const frag = document.createDocumentFragment()
    const canvases: HTMLCanvasElement[] = []
    for (let n = 1; n <= numPages; n++) {
      if (token !== renderToken.current) return
      const page = await doc.getPage(n)
      if (token !== renderToken.current) return
      const base = page.getViewport({ scale: 1 })
      const scale = (width / base.width) * zoom
      const viewport = page.getViewport({ scale: scale * dpr })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      canvas.style.width = `${Math.floor(viewport.width / dpr)}px`
      canvas.style.height = `${Math.floor(viewport.height / dpr)}px`
      canvas.style.display = 'block'
      canvas.style.background = '#fff'
      canvas.setAttribute('aria-label', `${name} — page ${n}`)
      frag.appendChild(canvas)
      canvases.push(canvas)
    }
    if (token !== renderToken.current) return
    host.replaceChildren(frag)
    for (let n = 1; n <= numPages; n++) {
      if (token !== renderToken.current) return
      const page = await doc.getPage(n)
      const base = page.getViewport({ scale: 1 })
      const scale = ((width / base.width) * zoom * dpr)
      const viewport = page.getViewport({ scale })
      const ctx = canvases[n - 1].getContext('2d')
      if (!ctx) continue
      await page.render({ canvasContext: ctx, viewport }).promise
    }
  }, [name, numPages, width, zoom])

  useEffect(() => {
    void renderPages()
  }, [renderPages])

  const stepZoom = (dir: 1 | -1) => setZoom((z) => Math.min(3, Math.max(0.5, Math.round((z + dir * 0.15) * 100) / 100)))

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--bone-6)] px-3">
        <span className="text-[11.5px] text-[var(--bone-35)]">
          {loading ? 'Preparing PDF preview…' : error ? 'Preview unavailable' : `${numPages} ${numPages === 1 ? 'page' : 'pages'}`}
        </span>
        {!loading && !error ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => stepZoom(-1)}
              className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] bg-[var(--bone-6)] text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
            >
              <Minus className="h-3 w-3" strokeWidth={2} />
            </button>
            <span className="w-10 text-center text-[11px] tabular-nums text-[var(--bone-50)]">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => stepZoom(1)}
              className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] bg-[var(--bone-6)] text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
            </button>
          </div>
        ) : null}
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto bg-[var(--bone-2)]">
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 px-6 text-center">
            <p className="text-[13.5px] text-[var(--bone-70)]">Could not preview this PDF</p>
            <p className="max-w-[360px] break-words text-[12.5px] text-[var(--bone-35)]">
              {error} Use “Open with” to view it in another app.
            </p>
          </div>
        ) : (
          <div ref={hostRef} className="mx-auto flex w-fit flex-col gap-3 px-4 py-4" />
        )}
      </div>
    </div>
  )
}
