import { widgetDocumentCss } from './style'
import type { WidgetSurface } from './surface'

export interface CaptureWidgetOptions {
  code: string
  surface: WidgetSurface
  /** Render width in px (compact 380 / wide 680). */
  width: number
  dark: boolean
  tokensCss: string
  /** Transparent background instead of the app surface colour. */
  transparent?: boolean
  /** Canvas surface height (px); other surfaces measure their content. */
  fixedHeight?: number
}

function stripInteractive(html: string): string {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  parsed.querySelectorAll('script, noscript, iframe, object, embed').forEach((el) => el.remove())
  parsed.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name)
      if ((attr.name === 'src' || attr.name === 'href') && /^javascript:/i.test(attr.value.trim())) el.removeAttribute(attr.name)
    }
  })
  return parsed.body.innerHTML
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Client-side PNG capture of a chat widget (no new dependency): renders the widget's static HTML
 * into a same-origin hidden iframe, serializes the laid-out DOM into an SVG <foreignObject> and
 * draws it on a 2× canvas. SVG/bare diagrams and framed HTML capture exactly; canvases filled by
 * scripts (games) come out empty — caller falls back to "Open as full page → print".
 */
export async function captureWidgetPng(opts: CaptureWidgetOptions): Promise<Blob> {
  const width = Math.max(240, Math.round(opts.width))
  const html = stripInteractive(opts.code)
  if (!html.trim()) throw new Error('Widget has no static content to capture.')

  const baseCss = widgetDocumentCss({ tokensCss: opts.tokensCss, mode: 'widget', surface: opts.surface })
  const extraCss = `
html, body { height: auto !important; overflow: hidden !important; background: transparent !important; }
body { padding: 12px !important; margin: 0 !important; width: ${width}px; }
#flowr-root { padding: 0 !important; }
`
  const doc = `<!DOCTYPE html><html data-theme="${opts.dark ? 'dark' : 'light'}"><head><meta charset="utf-8"><style>${baseCss}\n${extraCss}</style></head><body>${html}</body></html>`

  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText = `position:fixed;left:-9999px;top:0;width:${width}px;height:1600px;border:0;opacity:0;pointer-events:none;`
  frame.srcdoc = doc
  document.body.appendChild(frame)
  try {
    await new Promise<void>((resolve) => {
      const done = () => resolve()
      frame.addEventListener('load', done, { once: true })
      setTimeout(done, 1800)
    })
    const cdoc = frame.contentDocument
    if (!cdoc || !cdoc.body) throw new Error('Capture document unavailable.')
    try {
      await (cdoc as Document & { fonts?: FontFaceSet }).fonts?.ready
    } catch {
      /* fonts optional */
    }
    await wait(60)

    const metrics = cdoc.body.getBoundingClientRect()
    const measured = Math.ceil(metrics.height || cdoc.documentElement.scrollHeight || 120)
    const height = opts.surface === 'canvas' && opts.fixedHeight ? Math.round(opts.fixedHeight) : Math.min(1600, Math.max(48, measured))

    const clone = cdoc.body.cloneNode(true) as HTMLElement
    clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml')
    clone.setAttribute(
      'style',
      `width:${width}px;height:${height}px;margin:0;padding:12px;box-sizing:border-box;background:transparent;font-family:${getComputedStyle(cdoc.body).fontFamily || 'sans-serif'};`,
    )
    const styleEl = cdoc.createElement('style')
    styleEl.textContent = baseCss
    clone.insertBefore(styleEl, clone.firstChild)
    const xml = new XMLSerializer().serializeToString(clone)

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${xml}</foreignObject></svg>`
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    const img = new Image()
    img.decoding = 'sync'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Could not rasterize this visual — use "Open as full page" and print to PDF instead.'))
      img.src = url
    })

    const scale = 2
    const canvas = document.createElement('canvas')
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable.')
    ctx.scale(scale, scale)
    if (!opts.transparent) {
      ctx.fillStyle = opts.dark ? '#1b1b1b' : '#ffffff'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(img, 0, 0, width, height)

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('PNG export failed.')
    return blob
  } finally {
    frame.remove()
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
