/**
 * Render PDF pages to JPEG images for vision-capable models that don't accept PDF files natively.
 * Uses pdfjs-dist for layout/rasterization and @napi-rs/canvas for the bitmap surface.
 * This is page rendering (not OCR): scanned PDFs become viewable page images when the model has vision.
 */

export interface PdfPageImage {
  page: number
  mime: 'image/jpeg'
  data: Buffer
  width: number
  height: number
}

export interface RenderPdfPagesOptions {
  /** Max pages to render (hard cap 10). Default 5. */
  maxPages?: number
  /** Preferred render scale; reduced for very large pages. Default 1.5. */
  scale?: number
  /** JPEG quality 1–100. Default 82. */
  quality?: number
  /** Max bytes per rendered page image. Default 8 MB. */
  maxBytesPerPage?: number
}

export interface RenderPdfPagesResult {
  totalPages: number
  images: PdfPageImage[]
  notice?: string
}

const HARD_MAX_PAGES = 10
const MAX_EDGE_PX = 1600

type PdfJsPage = {
  getViewport: (opts: { scale: number }) => { width: number; height: number }
  render: (opts: { canvasContext: unknown; viewport: unknown }) => { promise: Promise<void> }
  cleanup?: () => void
}

type PdfJsDoc = {
  numPages: number
  getPage: (n: number) => Promise<PdfJsPage>
  destroy: () => Promise<void>
}

export async function renderPdfPageImages(
  buf: Buffer,
  opts: RenderPdfPagesOptions = {},
): Promise<RenderPdfPagesResult> {
  const maxPages = Math.max(1, Math.min(HARD_MAX_PAGES, opts.maxPages ?? 5))
  const quality = Math.max(40, Math.min(95, opts.quality ?? 82))
  const maxBytes = opts.maxBytesPerPage ?? 8 * 1024 * 1024
  let pdfjs: {
    getDocument: (o: Record<string, unknown>) => { promise: Promise<PdfJsDoc> }
  }
  let createCanvas: (w: number, h: number) => {
    getContext: (type: '2d') => unknown
    toBuffer: (mime: 'image/jpeg', quality?: number) => Buffer
  }
  try {
    pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as typeof pdfjs
    const canvasMod = (await import('@napi-rs/canvas')) as unknown as {
      createCanvas: (w: number, h: number) => ReturnType<typeof createCanvas>
    }
    createCanvas = canvasMod.createCanvas
  } catch (err) {
    return { totalPages: 0, images: [], notice: `PDF page rendering unavailable: ${err instanceof Error ? err.message : String(err)}` }
  }

  let doc: PdfJsDoc | null = null
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buf),
      useWorkerFetch: false,
      isEvalSupported: false,
      disableFontFace: true,
      verbosity: 0,
    }).promise
    const totalPages = doc.numPages
    const count = Math.min(totalPages, maxPages)
    const images: PdfPageImage[] = []
    for (let p = 1; p <= count; p++) {
      const page = await doc.getPage(p)
      const base = page.getViewport({ scale: 1 })
      const longest = Math.max(base.width, base.height, 1)
      const pref = opts.scale ?? 1.5
      const scale = Math.max(0.4, Math.min(pref, MAX_EDGE_PX / longest))
      const viewport = page.getViewport({ scale })
      const width = Math.max(1, Math.ceil(viewport.width))
      const height = Math.max(1, Math.ceil(viewport.height))
      const canvas = createCanvas(width, height)
      const ctx = canvas.getContext('2d')
      // White paper background — JPEG has no alpha and dark-theme PDFs should not turn black.
      try {
        ;(ctx as { fillStyle?: string; fillRect?: (x: number, y: number, w: number, h: number) => void }).fillStyle = '#ffffff'
        ;(ctx as { fillRect?: (x: number, y: number, w: number, h: number) => void }).fillRect?.(0, 0, width, height)
      } catch {
        /* best-effort */
      }
      await page.render({ canvasContext: ctx, viewport }).promise
      let data = canvas.toBuffer('image/jpeg', quality)
      if (data.length > maxBytes) data = canvas.toBuffer('image/jpeg', 60)
      images.push({ page: p, mime: 'image/jpeg', data, width, height })
      page.cleanup?.()
    }
    return {
      totalPages,
      images,
      ...(totalPages > count ? { notice: `Only the first ${count} of ${totalPages} pages were attached as images.` } : {}),
    }
  } catch (err) {
    return { totalPages: 0, images: [], notice: `Couldn’t render PDF pages: ${err instanceof Error ? err.message : String(err)}` }
  } finally {
    await doc?.destroy().catch(() => {})
  }
}
