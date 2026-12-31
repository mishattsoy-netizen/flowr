import { spawn } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Local PDF export without installs (2026-12-25): renders an HTML file with a headless
 * Chromium-family browser that already ships with the OS (Edge on Windows, Chrome/Chromium
 * elsewhere) — found by its real install path, never via PATH lookup.
 */

export function pdfBrowserCandidates(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform === 'win32') {
    const pf = env.ProgramFiles || 'C:\\Program Files'
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    const local = env.LOCALAPPDATA || ''
    return [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(local ? [path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
      ...(local ? [path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe')] : []),
    ]
  }
  if (platform === 'darwin') {
    const home = env.HOME || ''
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      ...(home ? [`${home}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`] : []),
    ]
  }
  return [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge',
  ]
}

export interface PdfBrowserProbe {
  exists?: (p: string) => boolean
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
}

/** First existing Chromium-family browser binary, or null. FLOWR_PDF_BROWSER overrides. */
function probeExists(opts: PdfBrowserProbe): (p: string) => boolean {
  return (
    opts.exists ??
    ((p: string) => {
      try {
        return fs.statSync(p).isFile()
      } catch {
        return false
      }
    })
  )
}

/** Every installed Chromium-family browser, override first, duplicates removed. */
export function listPdfBrowsers(opts: PdfBrowserProbe = {}): string[] {
  const exists = probeExists(opts)
  const env = opts.env ?? process.env
  const order: string[] = []
  const override = env.FLOWR_PDF_BROWSER
  if (override && exists(override)) order.push(override)
  for (const p of pdfBrowserCandidates(opts.platform ?? process.platform, env)) {
    if (exists(p) && !order.includes(p)) order.push(p)
  }
  return order
}

/** First existing Chromium-family browser binary, or null. FLOWR_PDF_BROWSER overrides. */
export function findPdfBrowser(opts: PdfBrowserProbe = {}): string | null {
  return listPdfBrowsers(opts)[0] ?? null
}

export interface HtmlToPdfOptions {
  /** Existing HTML file to print. */
  htmlPath?: string
  /** Inline HTML (written to a temp file first). */
  html?: string
  /** Absolute output .pdf path. */
  outAbs: string
  /** Explicit browser binary (tests); undefined = auto-detect, null = force "not found". */
  browser?: string | null
  timeoutMs?: number
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

const CALM_CHROMIUM_ARGS = [
  '--headless',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--metrics-recording-only',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-features=Translate,BackForwardCache,OptimizationHints',
]

async function renderHtmlToPdf(
  browser: string,
  opts: HtmlToPdfOptions,
  timeoutMs: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-pdf-'))
  const profile = path.join(tmp, 'profile')
  let htmlPath = opts.htmlPath ?? ''
  if (!htmlPath && typeof opts.html === 'string') {
    htmlPath = path.join(tmp, 'document.html')
    fs.writeFileSync(htmlPath, opts.html, 'utf8')
  }
  if (!htmlPath || !fs.existsSync(htmlPath)) {
    fs.rmSync(tmp, { recursive: true, force: true })
    return { ok: false, error: 'The HTML source file does not exist.' }
  }
  try {
    fs.mkdirSync(path.dirname(opts.outAbs), { recursive: true })
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true })
    return { ok: false, error: `Could not create the output folder: ${err instanceof Error ? err.message : String(err)}` }
  }
  // A stale PDF from an earlier run would make the wait succeed with old content.
  try {
    fs.rmSync(opts.outAbs, { force: true })
  } catch {
    /* ignore */
  }

  const args = [
    ...CALM_CHROMIUM_ARGS,
    `--user-data-dir=${profile}`,
    '--no-pdf-header-footer',
    `--print-to-pdf=${opts.outAbs}`,
    pathToFileURL(htmlPath).href,
  ]

  return new Promise((resolve) => {
    let settled = false
    let stderr = ''
    let child: ReturnType<typeof spawn>
    const finish = (res: { ok: true } | { ok: false; error: string }) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        fs.rmSync(tmp, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
      resolve(res)
    }
    const waitForPdf = async (): Promise<void> => {
      for (let i = 0; i < 40; i++) {
        try {
          const st = fs.statSync(opts.outAbs)
          if (st.size > 0) {
            finish({ ok: true })
            return
          }
        } catch {
          /* not written yet */
        }
        await sleep(250)
      }
      finish({
        ok: false,
        error: `The PDF was not written${stderr.trim() ? ` — ${stderr.trim().slice(-400)}` : ''}. Check the HTML renders (no missing local files) and try again.`,
      })
    }
    try {
      child = spawn(browser, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    } catch (err) {
      finish({ ok: false, error: `Could not start the PDF renderer: ${err instanceof Error ? err.message : String(err)}` })
      return
    }
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString('utf8')).slice(-4000)
    })
    child.on('error', (err) => finish({ ok: false, error: `Could not start the PDF renderer: ${err.message}` }))
    child.on('close', () => {
      if (!settled) void waitForPdf()
    })
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* already gone */
      }
      finish({
        ok: false,
        error: `PDF export timed out after ${Math.round(timeoutMs / 1000)}s${stderr.trim() ? ` — ${stderr.trim().slice(-300)}` : ''}.`,
      })
    }, timeoutMs)
    if (typeof (timer as { unref?: () => void }).unref === 'function') (timer as { unref: () => void }).unref()
  })
}

/** Print an HTML file to PDF with headless Edge/Chrome. Tries each installed browser before giving up. */
export async function htmlToPdf(opts: HtmlToPdfOptions): Promise<{ ok: true } | { ok: false; error: string }> {
  const browsers = opts.browser === undefined ? listPdfBrowsers() : opts.browser ? [opts.browser] : []
  if (browsers.length === 0) {
    return {
      ok: false,
      error:
        'No Chromium-based browser (Edge, Chrome or Chromium) was found on this computer. PDF export renders with one of those — install nothing; export the HTML instead and tell the user which browser is missing.',
    }
  }
  const baseTimeout = Math.max(5_000, opts.timeoutMs ?? 45_000)
  // With several installed browsers, cap each attempt so one stuck renderer can't eat the whole tool time.
  const attemptTimeout = browsers.length > 1 ? Math.min(baseTimeout, 30_000) : baseTimeout
  let lastError = 'PDF export failed.'
  for (const browser of browsers) {
    const res = await renderHtmlToPdf(browser, opts, attemptTimeout)
    if (res.ok) return res
    lastError = res.error
  }
  return {
    ok: false,
    error: browsers.length > 1 ? `${lastError} Tried ${browsers.length} installed browsers.` : lastError,
  }
}

export interface HtmlToPngOptions {
  /** Existing HTML file to capture. */
  htmlPath?: string
  /** Inline HTML (written to a temp file first). */
  html?: string
  width: number
  height: number
  /** Output raster scale (1–3). Device pixel ratio for the capture; file is width*scale × height*scale. */
  scale?: number
  /** Absolute output .png path. */
  outAbs: string
  /** Explicit browser binary (tests); undefined = auto-detect, null = force "not found". */
  browser?: string | null
  timeoutMs?: number
}

/**
 * Capture an HTML page to PNG with the same headless Edge/Chrome used for PDF (S8.1 board export).
 * Uses Chrome's `--screenshot` with a fixed viewport and device scale factor.
 */
export async function htmlToPng(opts: HtmlToPngOptions): Promise<{ ok: true } | { ok: false; error: string }> {
  const browser = opts.browser === undefined ? findPdfBrowser() : opts.browser
  if (!browser) {
    return {
      ok: false,
      error: 'No Chromium-based browser (Edge, Chrome or Chromium) was found on this computer. PNG export renders with one of those — install nothing; export the SVG instead.',
    }
  }
  const width = Math.max(1, Math.round(opts.width))
  const height = Math.max(1, Math.round(opts.height))
  const scale = Math.min(3, Math.max(1, opts.scale ?? 1))
  const timeoutMs = Math.max(5_000, opts.timeoutMs ?? 60_000)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-png-'))
  const profile = path.join(tmp, 'profile')
  let htmlPath = opts.htmlPath ?? ''
  if (!htmlPath && typeof opts.html === 'string') {
    htmlPath = path.join(tmp, 'page.html')
    fs.writeFileSync(htmlPath, opts.html, 'utf8')
  }
  if (!htmlPath || !fs.existsSync(htmlPath)) {
    fs.rmSync(tmp, { recursive: true, force: true })
    return { ok: false, error: 'The HTML source file does not exist.' }
  }
  try {
    fs.mkdirSync(path.dirname(opts.outAbs), { recursive: true })
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true })
    return { ok: false, error: `Could not create the output folder: ${err instanceof Error ? err.message : String(err)}` }
  }
  try {
    fs.rmSync(opts.outAbs, { force: true })
  } catch {
    /* ignore */
  }

  const args = [
    '--headless',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--metrics-recording-only',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-features=Translate,BackForwardCache,OptimizationHints',
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    `--force-device-scale-factor=${scale}`,
    `--window-size=${width},${height}`,
    `--screenshot=${opts.outAbs}`,
    pathToFileURL(htmlPath).href,
  ]

  return new Promise((resolve) => {
    let settled = false
    let stderr = ''
    let child: ReturnType<typeof spawn>
    const timer = setTimeout(() => {
      try {
        child?.kill()
      } catch {
        /* already gone */
      }
      finish({ ok: false, error: `PNG export timed out after ${Math.round(timeoutMs / 1000)}s.` })
    }, timeoutMs)
    if (typeof (timer as { unref?: () => void }).unref === 'function') (timer as { unref: () => void }).unref()
    const finish = (res: { ok: true } | { ok: false; error: string }) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        fs.rmSync(tmp, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
      resolve(res)
    }
    const waitForPng = async (): Promise<void> => {
      for (let i = 0; i < 40; i++) {
        try {
          const st = fs.statSync(opts.outAbs)
          if (st.size > 0) {
            finish({ ok: true })
            return
          }
        } catch {
          /* not written yet */
        }
        await sleep(250)
      }
      finish({ ok: false, error: `The PNG was not written${stderr.trim() ? ` — ${stderr.trim().slice(-400)}` : ''}.` })
    }
    try {
      child = spawn(browser, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    } catch (err) {
      finish({ ok: false, error: `Could not start the PNG renderer: ${err instanceof Error ? err.message : String(err)}` })
      return
    }
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString('utf8')).slice(-4000)
    })
    child.on('error', (err) => finish({ ok: false, error: `Could not start the PNG renderer: ${err.message}` }))
    child.on('close', () => {
      if (!settled) void waitForPng()
    })
  })
}
