"use client";

import { useStore, EditorBlock } from '@/data/store';
import { X, Plus, Minus, ArrowDown, ArrowRight } from 'lucide-react';
import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Toggle } from '../ui/Toggle';
import { Segmented } from '@/components/settings/kit';
import { cn } from '@/lib/utils';
import { blocksToExportHtml, escapeHtml } from '@/lib/editor/blocksToExportHtml';

const PAGE_MARGIN_MM = 15;

// Fallbacks mirror globals.css's --export-* tokens in case the stylesheet hasn't loaded yet
// (or an old cached build lacks them) - keeps the export from silently rendering unstyled.
const EXPORT_TOKEN_FALLBACKS: Record<string, string> = {
  '--export-text-light': '#111111',
  '--export-text-dark': '#f5f5f5',
  '--export-page-bg-light': '#ffffff',
  '--export-page-bg-dark': '#111111',
  '--export-chrome-border-light': 'rgba(0,0,0,0.22)',
  '--export-chrome-border-dark': 'rgba(255,255,255,0.24)',
  '--export-chrome-bg-light': 'rgba(0,0,0,0.06)',
  '--export-chrome-bg-dark': 'rgba(255,255,255,0.09)',
  '--export-list-marker-light': '#5a5a5a',
  '--export-list-marker-dark': '#a8a8a8',
  '--brand-blue': '#2A78D6',
};

// Reads the fixed --export-* tokens from globals.css (:root, not .dark-scoped) so the export's
// own light/dark toggle stays in sync with a single source of truth designers can edit in one
// place, instead of duplicating colors here. These are deliberately NOT the app's --bone-*
// tokens: --bone-* flips with the app's current .dark class, but the export has its own
// independent theme toggle and must resolve correctly no matter what theme the app is in.
function readExportToken(name: string): string {
  if (typeof window === 'undefined') return EXPORT_TOKEN_FALLBACKS[name] ?? '';
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || EXPORT_TOKEN_FALLBACKS[name] || '';
}

/**
 * Resolve a next/font CSS variable (--font-display / --font-sans / --font-mono) to the
 * literal family list the live document actually uses. The vars are attached to <html> by
 * next/font; resolving them with a getComputedStyle probe and handing paged.js / the native
 * export stylesheet the literal family name avoids depending on var() resolution inside
 * paged.js's separately-parsed stylesheet pipeline or Electron's printToPDF snapshot.
 */
function resolveFontFamily(kind: 'serif' | 'sans' | 'mono'): string {
  const varName = kind === 'serif' ? '--font-display' : kind === 'sans' ? '--font-sans' : '--font-mono';
  const fallback =
    kind === 'serif'
      ? 'Georgia, "Times New Roman", serif'
      : kind === 'sans'
        ? '"DM Sans", system-ui, sans-serif'
        : '"DM Mono", ui-monospace, monospace';
  if (typeof window === 'undefined') return fallback;
  const probe = document.createElement('div');
  probe.style.cssText = `position:absolute; visibility:hidden; pointer-events:none; font-family: var(${varName}, ${fallback});`;
  document.body.appendChild(probe);
  const resolved = getComputedStyle(probe).fontFamily.trim();
  probe.remove();
  return resolved || fallback;
}

interface ExportFonts {
  /** Face for headings and the note title (display serif for serif notes, sans for sans notes). */
  headingFont: string;
  /** Face for code blocks / inline code (DM Mono). */
  monoFont: string;
  headingLetterSpacing: string;
}

// Per-element styling shared by the on-screen paged.js preview and the native Electron
// export path - both render the same blocksToExportHtml() markup and must look identical.
function buildContentCss(scope: string, isDark: boolean, fonts: ExportFonts): string {
  const mode = isDark ? 'dark' : 'light';
  const linkColor = readExportToken(`--export-text-${mode}`);
  // Pills and tables share one "chrome" palette so they read with the same weight on the
  // page in both themes.
  const chromeBorder = readExportToken(`--export-chrome-border-${mode}`);
  const chromeBg = readExportToken(`--export-chrome-bg-${mode}`);
  // Reference pills mirror the note editor's inline pills (FlowrRefView in NodeViews.tsx):
  // 0.9em medium text in a 6% ink chip, 6px radius, no stroke, 12px kind icon at 60% ink.
  const pillBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
  const pillText = isDark ? 'rgba(245,245,245,0.92)' : 'rgba(17,17,17,0.92)';
  const pillIcon = isDark ? 'rgba(245,245,245,0.6)' : 'rgba(0,0,0,0.6)';
  const tableBorder = chromeBorder;
  const tableHeaderBg = chromeBg;
  const listMarker = readExportToken(`--export-list-marker-${mode}`);
  const listMarkerFaded = isDark ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)';
  const checkboxAccent = readExportToken('--brand-blue') || '#2A78D6';
  const headingFont = fonts.headingFont;
  const monoFont = fonts.monoFont;
  const headingLs = fonts.headingLetterSpacing;
  return `
    /* The app's global :root body *:not(...) rule forces the APP theme's letter-spacing
       onto every element in the document (0.04em dark / -0.01em light) with higher
       specificity than plain scoped selectors. Reset tracking inside the export scope so
       the export's own light/dark theme controls typography instead of the app's theme
       (the :not(#_) boost wins specificity without affecting matching). */
    ${scope} *:not(code):not(pre):not(kbd):not(samp):not(#_) { letter-spacing: inherit !important; }
    ${scope} a { color: ${linkColor}; text-decoration: underline; text-decoration-color: ${chromeBorder}; text-underline-offset: 2.5px; }
    /* Stored note content renders pills as .inline-link-btn (and .entity-pill from markdown),
       and the app's global .inline-link-btn rule styles them with the APP theme's var(--bone-*)
       tokens plus color:!important - since the preview shares the document, that rule wins
       unless overridden with !important here. Without this, pills followed the app theme
       instead of the export theme (invisible light pills in a dark app, and vice versa). */
    ${scope} a.entity-pill, ${scope} a.inline-link-btn {
      display: inline-flex !important;
      align-items: center !important;
      gap: 4px;
      padding: 1px 6px !important;
      margin: 0 !important;
      background-color: ${pillBg} !important;
      border: 0 !important;
      border-radius: 6px !important;
      font-weight: 500 !important;
      font-size: 0.9em !important;
      line-height: 1.45 !important;
      vertical-align: baseline;
      text-decoration: none !important;
      color: ${pillText} !important;
      white-space: nowrap;
    }
    ${scope} a.entity-pill > span:last-child, ${scope} a.inline-link-btn > span:last-child { max-width: none; overflow: visible; text-overflow: clip; }
    ${scope} a.entity-pill svg, ${scope} a.inline-link-btn svg { width: 12px; height: 12px; flex: 0 0 auto; color: ${pillIcon}; }
    /* Math (KaTeX markup from blocksToExportHtml, katex.min.css is loaded app-wide). */
    ${scope} .katex { color: ${linkColor}; letter-spacing: 0 !important; }
    ${scope} .katex-display { margin: 10px 0 12px; }
    ${scope} .katex-display > .katex { font-size: 1.28em; }
    ${scope} .pdf-export-math-fallback { font-family: ${monoFont}; font-size: 0.92em; }
    ${scope} strong, ${scope} b { font-weight: 650; }
    ${scope} em, ${scope} i { font-style: italic; }
    ${scope} u { text-decoration: underline; text-underline-offset: 2.5px; }
    ${scope} s, ${scope} del { text-decoration: line-through; color: ${listMarker}; }
    /* Headings use the display serif (or sans for sans notes) at the editor's 500 weight,
       sizes and rhythm (.flowr-heading-row / .flowr-heading-content in globals.css). */
    ${scope} h1:not(#_) { font-family: ${headingFont}; font-size: 1.75rem; font-weight: 500; line-height: 1.22; letter-spacing: ${headingLs} !important; margin: 30px 0 10px; }
    ${scope} h2:not(#_) { font-family: ${headingFont}; font-size: 1.375rem; font-weight: 500; line-height: 1.28; letter-spacing: ${headingLs} !important; margin: 26px 0 8px; }
    ${scope} h3:not(#_) { font-family: ${headingFont}; font-size: 1.125rem; font-weight: 500; line-height: 1.35; letter-spacing: ${headingLs} !important; margin: 22px 0 6px; }
    ${scope} h1.pdf-export-title:not(#_) { font-family: ${headingFont}; font-size: 2.5rem; font-weight: 500; line-height: 1.15; letter-spacing: ${headingLs} !important; margin: 0 0 18px; opacity: 0.92; }
    ${scope} p { margin: 0 0 11px; }
    /* Empty blocks in the note (blank lines the author left for spacing) render as empty
       <p>s, which have no line box and collapse to zero height - preserve them as a
       one-row gap so the exported PDF keeps the note's vertical rhythm. */
    ${scope} p:empty { min-height: 1.65em; }
    /* Tailwind preflight resets ol/ul { list-style: none } globally and this stylesheet
       lives in the same document as the app, so that reset otherwise silently strips
       every bullet/number in the export. */
    /* Lists replicate the editor's ListBlock geometry (see ListBlock.tsx marker()): text
       sits 22px after the row start and each nesting level adds that same step via the
       parent li; markers are tiny 5.5px shapes cycling filled circle -> hollow rounded
       square -> filled square by depth, in muted gray. Browser-default list markers look
       nothing like this, so ul markers are ::before dots and list-style is disabled. */
    ${scope} ul { margin: 6px 0 12px; padding-left: 0; list-style: none; }
    ${scope} ol { margin: 6px 0 12px; padding-left: 22px; list-style: decimal; }
    ${scope} ul ul, ${scope} ul ol, ${scope} ol ul, ${scope} ol ol { margin: 0; }
    ${scope} ul ul { padding-left: 0; }
    ${scope} ul > li { display: block; position: relative; margin: 4px 0; padding: 0 0 0 22px; }
    ${scope} ol > li { display: list-item; margin: 4px 0; padding: 0; }
    ${scope} ol > li::marker { color: ${listMarkerFaded}; }
    ${scope} ol ol { list-style: lower-alpha; }
    ${scope} ol ol ol { list-style: lower-roman; }
    ${scope} ul > li::before { content: ''; position: absolute; left: 4px; top: 0.62em; width: 5.5px; height: 5.5px; background: ${listMarker}; border-radius: 50%; }
    ${scope} ul ul > li::before { background: transparent; border: 1px solid ${listMarker}; border-radius: 1.5px; }
    ${scope} ul ul ul > li::before { background: ${listMarker}; border: none; border-radius: 1px; }
    ${scope} ul ul ul ul > li::before { background: ${listMarker}; border: none; border-radius: 50%; }
    ${scope} ul.pdf-export-dashed > li::before { width: 8px; height: 1.5px; border: none; border-radius: 0; background: ${listMarker}; top: 0.85em; }
    ${scope} ul.pdf-export-dashed ul.pdf-export-dashed > li::before { width: 6px; }
    ${scope} blockquote { margin: 14px 0; padding: 2px 0 2px 14px; border-left: 2px solid ${chromeBorder}; color: ${listMarker}; }
    ${scope} blockquote p { margin-bottom: 6px; }
    ${scope} blockquote p:last-child { margin-bottom: 0; }
    ${scope} hr { border: 0; border-top: 1px solid ${chromeBorder}; margin: 24px 0; }
    /* Task list checkboxes match the editor: 18px rounded box, brand-blue fill + white tick
       when checked, muted struck-through label (see .flowr-tiptap ul[data-type='taskList']). */
    ${scope} li.pdf-export-checklist-item { display: flex; align-items: flex-start; gap: 8px; margin: 5px 0; padding-left: 0; }
    ${scope} li.pdf-export-checklist-item::before { content: none; }
    ${scope} .pdf-export-checkbox { flex-shrink: 0; box-sizing: border-box; width: 18px; height: 18px; margin-top: 3px; display: inline-flex; align-items: center; justify-content: center; border: 1.7px solid ${chromeBorder}; border-radius: 5px; background: transparent; }
    ${scope} li.pdf-export-checklist-item.checked .pdf-export-checkbox { background: ${checkboxAccent}; border-color: ${checkboxAccent}; }
    ${scope} li.pdf-export-checklist-item.checked .pdf-export-checkbox::after { content: ''; width: 9px; height: 5px; border-left: 2px solid #fff; border-bottom: 2px solid #fff; transform: translateY(-1px) rotate(-45deg); }
    ${scope} li.pdf-export-checklist-item > div { flex: 1; min-width: 0; }
    ${scope} li.pdf-export-checklist-item.checked > div { color: ${listMarker}; text-decoration: line-through; text-decoration-color: ${chromeBorder}; }
    /* Tables: the app's global table:not(.rdp-table) rules force app-theme --bone-* borders
       with !important, so the export rules below must also be !important (and scoped with a
       class) or table borders followed the app theme instead of the export theme. */
    ${scope} .pdf-export-table { display: table; width: 100% !important; border-collapse: separate !important; border-spacing: 0 !important; table-layout: auto; margin: 18px 0 22px; border: 1px solid ${tableBorder}; border-radius: 8px; overflow: hidden; font-size: 14px; line-height: 1.55; }
    ${scope} .pdf-export-table thead { display: table-header-group; }
    ${scope} .pdf-export-table tbody { display: table-row-group; }
    ${scope} .pdf-export-table tr { display: table-row; break-inside: avoid; }
    ${scope} .pdf-export-table th, ${scope} .pdf-export-table td { display: table-cell; border-bottom: 1px solid ${tableBorder} !important; border-right: 1px solid ${tableBorder} !important; border-top: none !important; border-left: none !important; padding: 9px 12px; text-align: left; vertical-align: top; }
    ${scope} .pdf-export-table th p, ${scope} .pdf-export-table td p { margin: 0; }
    ${scope} .pdf-export-table th:last-child, ${scope} .pdf-export-table td:last-child { border-right: none !important; }
    ${scope} .pdf-export-table tbody tr:last-child td, ${scope} .pdf-export-table tr:last-child td { border-bottom: none !important; }
    ${scope} .pdf-export-table thead th:not(#_) { background-color: ${tableHeaderBg}; font-weight: 600; font-size: 0.85em; text-transform: uppercase; letter-spacing: 0.03em !important; color: ${linkColor}; border-bottom: 1px solid ${tableBorder} !important; }
    ${scope} .pdf-export-table-border-horizontal th, ${scope} .pdf-export-table-border-horizontal td { border-right: none !important; }
    ${scope} .pdf-export-table-border-none th, ${scope} .pdf-export-table-border-none td { border-right: none !important; border-bottom: none !important; }
    ${scope} .pdf-export-table-border-none { border-color: transparent; }
    ${scope} .pdf-export-columns { display: flex; gap: 1em; }
    ${scope} .pdf-export-column { flex: 1; }
    /* Inline code + code blocks match the editor (.flowr-tiptap code/pre): DM Mono resolved
       to the live family, subtle chrome fill, 12px block radius. */
    ${scope} code { font-family: ${monoFont}; font-size: 0.88em; background: ${chromeBg}; border: 1px solid ${chromeBg}; border-radius: 5px; padding: 1px 5px; color: ${linkColor}; letter-spacing: 0; }
    ${scope} pre.pdf-export-code { margin: 14px 0; padding: 13px 16px; background: ${chromeBg}; border: 1px solid ${chromeBg}; border-radius: 12px; font-family: ${monoFont}; font-size: 13px; line-height: 1.6; color: ${linkColor}; white-space: pre-wrap; overflow-wrap: anywhere; letter-spacing: 0; }
    ${scope} pre.pdf-export-code code { background: transparent; border: 0; border-radius: 0; padding: 0; font-size: inherit; color: inherit; }
    ${scope} .pdf-export-figure { margin: 12px 0; display: flex; flex-direction: column; gap: 6px; }
    ${scope} .pdf-export-figure img, ${scope} .pdf-export-figure video { max-width: 100%; height: auto; border-radius: 10px; display: block; }
    ${scope} .pdf-export-figure figcaption { font-size: 12px; line-height: 1.4; color: ${listMarker}; text-align: center; }
    ${scope} .pdf-export-media-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 12px 0; }
    ${scope} .pdf-export-media-grid .pdf-export-figure { margin: 0; }
  `;
}

// rAF does not fire in a hidden/background tab, which used to leave pagination (and the
// native export's paint wait) stuck forever when the modal was opened or settings changed
// while the tab was not visible. Resolve on the next animation frame OR after a short
// timeout, whichever comes first so layout/paint gating always advances.
function nextPaint(): Promise<void> {
  return new Promise<void>(resolve => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(done, 100);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      done();
    });
  });
}

// Opening zoom for the preview, and what the percentage pill resets to.
const DEFAULT_ZOOM = 0.67;

const PAGE_SIZE_OPTIONS: Array<{ value: 'A4' | 'square' | 'presentation'; label: string }> = [
  { value: 'A4', label: 'A4' },
  { value: 'square', label: 'Square' },
  { value: 'presentation', label: 'Present' },
];
const LAYOUT_OPTIONS: Array<{ value: 'vertical' | 'horizontal'; label: string; icon: React.ReactNode }> = [
  { value: 'vertical', label: 'Vertical', icon: <ArrowDown className="h-3.5 w-3.5" strokeWidth={2} /> },
  { value: 'horizontal', label: 'Horizontal', icon: <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} /> },
];
const THEME_OPTIONS: Array<{ value: 'light' | 'dark'; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const FONT_OPTIONS: Array<{ value: 'serif' | 'sans'; label: string }> = [
  { value: 'serif', label: 'Serif' },
  { value: 'sans', label: 'Sans' },
];

export function PdfExportModal() {
  const { modal, closeModal } = useStore();
  const [includeTitle, setIncludeTitle] = useState(true);
  const [pageSize, setPageSize] = useState<'A4' | 'square' | 'presentation'>('A4');
  const [layout, setLayout] = useState<'vertical' | 'horizontal'>('vertical');
  const [landscape, setLandscape] = useState(false);
  // Default the export's font to the note's own font choice (entity.fontFamily); serif is
  // the editor default when the note has no explicit setting.
  const [font, setFont] = useState<'sans' | 'serif'>(() => {
    const state = useStore.getState();
    const current = state.modal;
    if (!current || current.kind !== 'pdfExport') return 'serif';
    const chosen =
      current.fontFamily ??
      state.entities?.find((e) => e.id === current.entityId)?.fontFamily;
    return chosen === 'sans' ? 'sans' : 'serif';
  });
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  // Which point of the page (as a 0..1 fraction of the outer box) should sit at the pane's
  // viewport center after a zoom change - captured before the change, applied by the layout
  // effect below once the resized box has been laid out. Without this, zooming visually
  // grows from the page's top-left (transform-origin: top left is required by the
  // scaled-box scroll-size pattern) instead of from the center of the current view.
  const pendingZoomCenter = useRef<{ fx: number; fy: number; zoom: number } | null>(null);
  const zoomOuterRef = useRef<HTMLDivElement>(null);
  // After a pagination run, scroll so the page's middle sits in the middle of the pane.
  // margin:auto only centers a page that FITS; at the default 67% an A4 page is slightly
  // taller than most panes, so it top-anchors (correct - keeps the top reachable) but reads
  // as "shifted down" until the scroll position is centered too.
  const pendingCenterScrollRef = useRef(false);

  const previewRef = useRef<HTMLDivElement>(null);
  const pagesRenderTargetRef = useRef<HTMLDivElement>(null);
  const nativeExportRef = useRef<HTMLDivElement>(null);
  const paginationRunId = useRef(0);
  // paged.js's Previewer is not safe to run concurrently in the same document (two runs
  // racing over the shared style[data-pagedjs-inserted-styles] tags can hang the second
  // preview() forever). Chain pagination runs so only one Previewer is in flight; superseded
  // runs skip themselves at the start via the runId/cancelled guards.
  const paginationChainRef = useRef<Promise<void>>(Promise.resolve());
  const [isPaginating, setIsPaginating] = useState(false);
  const isPaginatingRef = useRef(false);
  const [paginationError, setPaginationError] = useState<string | null>(null);
  const [pageThumbs, setPageThumbs] = useState<number[]>([]);
  const [activePage, setActivePage] = useState(0);
  // Natural (unscaled) size of one page, in CSS px. transform:scale() only affects paint,
  // not layout/scroll size - the pane would always think it needs to scroll for the full
  // ~794x1123 A4 box regardless of zoom unless the wrapper is given an explicit scaled size.
  const [pageNaturalSize, setPageNaturalSize] = useState<{ w: number; h: number } | null>(null);

  const modalActive = !!modal && modal.kind === 'pdfExport';
  const blocks = modalActive ? (modal as any).blocks as EditorBlock[] : [];
  const entityTitle = modalActive ? (modal as any).entityTitle as string : '';

  let pageWidthMm = 210;
  let pageHeightMm = 297;
  let cssPageSize = 'A4';

  if (pageSize === 'square') {
    pageWidthMm = 210;
    pageHeightMm = 210;
    cssPageSize = '210mm 210mm';
  } else if (pageSize === 'presentation') {
    pageWidthMm = 297;
    pageHeightMm = 167;
    cssPageSize = '297mm 167mm';
  } else {
    if (landscape) {
      pageWidthMm = 297;
      pageHeightMm = 210;
      cssPageSize = 'A4 landscape';
    } else {
      pageWidthMm = 210;
      pageHeightMm = 297;
      cssPageSize = 'A4 portrait';
    }
  }

  // Load paged.js as a plain classic <script>, not an ES/CJS import. Its published dist
  // bundles an old legacy dependency chain (event-emitter -> d -> es5-ext) that breaks when
  // a bundler (webpack/Turbopack/Vite) re-parses the already-built file - the shim closures
  // get split across module boundaries and `contains.call` ends up undefined at runtime.
  // Running it as an untouched script tag (exposing window.Paged) sidesteps that entirely.
  const loadPagedScript = useCallback((): Promise<any> => {
    const w = window as any;
    if (w.Paged?.Previewer) return Promise.resolve(w.Paged);
    if (w.__pagedScriptPromise) return w.__pagedScriptPromise;

    w.__pagedScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/paged.js';
      script.async = true;
      script.onload = () => resolve(w.Paged);
      script.onerror = () => reject(new Error('Failed to load paged.js'));
      document.head.appendChild(script);
    });
    return w.__pagedScriptPromise;
  }, []);

  // Run paged.js against clean, semantic, read-only export markup built directly from the
  // block data (blocksToExportHtml) - not a clone of the interactive editor's BlockRenderer
  // tree. BlockRenderer renders drag handles, hover chrome, contentEditable, and deeply
  // nested flex wrappers meant for editing; feeding that DOM to paged.js's layout/fragmentation
  // engine caused reordered, duplicated, and dropped content. Plain <p>/<h1>/<ul>/<table>
  // markup is what a layout engine expects and needs no flex-flatten hacks at all.
  useEffect(() => {
    if (!modalActive) return;
    let cancelled = false;
    const runId = ++paginationRunId.current;

    const paginate = async () => {
      if (cancelled || runId !== paginationRunId.current) return;
      const outerTarget = pagesRenderTargetRef.current;
      if (!outerTarget) return;

      setIsPaginating(true);
      isPaginatingRef.current = true;
      setPaginationError(null);

      // Each run gets its own child mount so an overlapping/superseded run (React
      // StrictMode double-invoke, or a settings change firing before the previous run's
      // async preview() finished) can never append into a container another run is still
      // writing to - that interleaving is what caused reordered/duplicated/missing content.
      // The mount must be attached to the live document (off-screen) before preview() runs -
      // paged.js measures layout via getBoundingClientRect during rendering and throws on a
      // detached node. It's swapped into the visible target only once pagination succeeds.
      const mount = document.createElement('div');
      mount.className = 'pdf-pages-mount';
      mount.style.cssText = 'position:absolute; top:0; left:-99999px; visibility:hidden;';
      document.body.appendChild(mount);

      try {
        // Let layout/fonts settle before pagination so measured heights are final.
        await Promise.resolve((document as any).fonts?.ready).catch(() => {});
        await nextPaint();

        if (cancelled || runId !== paginationRunId.current) return;

        const { Previewer } = await loadPagedScript();

        if (cancelled || runId !== paginationRunId.current) return;

        // Previewer's Polisher appends a <style> to document.head on every run and never
        // removes the previous one - clear stale ones so settings changes don't accumulate styles.
        document.head.querySelectorAll('style[data-pagedjs-inserted-styles]').forEach(el => el.remove());

        const contentHtml = blocksToExportHtml(blocks);
        const titleHtml = includeTitle ? `<h1 class="pdf-export-title">${escapeHtml(entityTitle)}</h1>` : '';

        const isDark = theme === 'dark';
        // Resolve the next/font CSS vars to the literal family lists the live document uses
        // (next/font sets the vars on <html>; paged.js parses its stylesheet separately, so
        // handing it literal family names avoids var() resolution issues). Body copy stays in
        // the body sans face (as in the editor's .flowr-tiptap); the note's font choice picks
        // the heading/title face (display serif vs sans) and code uses the mono face.
        const resolvedSans = resolveFontFamily('sans');
        const resolvedDisplay = resolveFontFamily('serif');
        const resolvedMono = resolveFontFamily('mono');
        const headingFont = font === 'serif' ? resolvedDisplay : resolvedSans;
        const headingLetterSpacing = font === 'sans' ? '-0.015em' : '-0.005em';

        const exportMode = isDark ? 'dark' : 'light';
        const pageBg = readExportToken(`--export-page-bg-${exportMode}`);
        const pageText = readExportToken(`--export-text-${exportMode}`);

        const stylesheet = `
          @page {
            size: ${pageWidthMm}mm ${pageHeightMm}mm;
            margin: ${PAGE_MARGIN_MM}mm;
          }
          .pagedjs_page {
            background-color: ${pageBg};
          }
          .pagedjs_page_content:not(#_) {
            color: ${pageText};
            font-family: ${resolvedSans};
            font-size: 16px;
            letter-spacing: -0.005em !important;
            line-height: 1.65;
          }
          ${buildContentCss('.pagedjs_page_content', isDark, {
            headingFont,
            monoFont: resolvedMono,
            headingLetterSpacing,
          })}
        `;

        const previewer = new Previewer();
        // Polisher.add() only treats a stylesheet arg as inline CSS text when it's an
        // object map ({ key: cssText }) - a plain string is instead treated as a URL to
        // XHR-fetch. Passing a raw CSS string directly made it try to GET the CSS text
        // itself as a path, which resolved to an unrelated page and broke pagination.
        await previewer.preview(`${titleHtml}${contentHtml}`, [{ 'pdf-export-inline': stylesheet }], mount);

        if (cancelled || runId !== paginationRunId.current) {
          mount.remove();
          return;
        }

        // Measure and mark the initial active page BEFORE the swap: the mount is still
        // off-screen with visibility:hidden, which preserves layout (offsetWidth is real),
        // but the instant it lands inside .pdf-pages-target the only-active-page-visible
        // CSS makes every non-active page display:none and it measures 0x0 - which
        // previously zeroed the wrapper (page painted off-center from a zero-size point,
        // no scrollbar) and killed the auto-fit (stuck at the default zoom).
        const pages = mount.querySelectorAll('.pagedjs_page');
        pages.forEach((p, i) => p.classList.toggle('pdf-active-page', i === 0));
        const firstPage = pages[0] as HTMLElement | undefined;
        const naturalW = firstPage?.offsetWidth ?? 0;
        const naturalH = firstPage?.offsetHeight ?? 0;

        mount.style.cssText = '';
        outerTarget.innerHTML = '';
        outerTarget.appendChild(mount);

        setPageThumbs(Array.from({ length: pages.length }));
        setActivePage(0);
        if (naturalW > 0 && naturalH > 0) {
          setPageNaturalSize({ w: naturalW, h: naturalH });
          pendingCenterScrollRef.current = true;
        }

        // The preview opens at the fixed default zoom (67%, per design preference) rather
        // than auto-fitting to the pane; fit-to-pane remains available via the zoom
        // controls' reset button.
      } catch (err) {
        mount.remove();
        if (cancelled || runId !== paginationRunId.current) return;
        console.error('PDF pagination failed:', err);
        setPaginationError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled && runId === paginationRunId.current) {
          setIsPaginating(false);
          isPaginatingRef.current = false;
        }
      }
    };

    const chained = paginationChainRef.current.then(paginate, paginate);
    paginationChainRef.current = chained.catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [blocks, includeTitle, entityTitle, font, theme, pageWidthMm, pageHeightMm, modalActive, loadPagedScript]);

  // Zoom via ctrl/cmd + wheel; plain wheel/trackpad steps between pages one at a time
  // (Adobe-style paging) instead of free scrolling. The pane shows exactly one page at a
  // time, always centered - this sidesteps an entire class of bugs from the previous
  // continuous-scroll layout: centering content that can be larger than the pane on both
  // axes, and the on-screen "layout" toggle (vertical/horizontal) fighting a single scroll
  // container, both had no clean fix because a fully centered page never overflows both
  // sides of the pane at once, while a scrollable multi-page strip necessarily can.
  // All manual zoom changes go through this so the point of the page at the viewport
  // center stays at the viewport center: the page fraction under the center is captured
  // BEFORE the zoom state changes, and the layout effect below re-scrolls to it after the
  // resized box has been laid out. Without this, zoom visually grows from the page's
  // top-left corner (transform-origin: top left is required by the scaled-box pattern).
  const applyZoomCentered = useCallback((compute: (prev: number) => number) => {
    const pane = previewRef.current;
    const outer = zoomOuterRef.current;
    let pending: { fx: number; fy: number } | null = null;
    if (pane && outer) {
      const paneRect = pane.getBoundingClientRect();
      const outerRect = outer.getBoundingClientRect();
      if (outerRect.width > 0 && outerRect.height > 0) {
        pending = {
          fx: (paneRect.left + paneRect.width / 2 - outerRect.left) / outerRect.width,
          fy: (paneRect.top + paneRect.height / 2 - outerRect.top) / outerRect.height,
        };
      }
    }
    setZoom(prev => {
      const next = Math.max(0.1, Math.min(3, compute(prev)));
      // Setting a ref from inside an updater is safe here: it's idempotent, so React
      // double-invoking the updater (StrictMode) just writes the same value twice.
      if (next !== prev && pending) pendingZoomCenter.current = { ...pending, zoom: next };
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    const pane = previewRef.current;
    const outer = zoomOuterRef.current;
    const pending = pendingZoomCenter.current;
    if (!pane || !outer || !pending || pending.zoom !== zoom) return;
    pendingZoomCenter.current = null;
    const paneRect = pane.getBoundingClientRect();
    const outerRect = outer.getBoundingClientRect();
    // Scroll by however far the captured page-point has drifted from the viewport center.
    // Delta form (+=) is robust to the pane's padding and the wrapper's auto margins; the
    // browser clamps to the valid scroll range when the page still fits.
    pane.scrollLeft += (outerRect.left + pending.fx * outerRect.width) - (paneRect.left + paneRect.width / 2);
    pane.scrollTop += (outerRect.top + pending.fy * outerRect.height) - (paneRect.top + paneRect.height / 2);
  }, [zoom]);

  // Center the scroll position after each pagination run (see pendingCenterScrollRef).
  // Runs on the commit that renders the new pageNaturalSize, so the sized wrapper is
  // already laid out and scrollWidth/Height are final. No-op (0/2 = 0) when the page fits.
  useLayoutEffect(() => {
    if (!pendingCenterScrollRef.current) return;
    const pane = previewRef.current;
    if (!pane || !pageNaturalSize) return;
    pendingCenterScrollRef.current = false;
    pane.scrollLeft = (pane.scrollWidth - pane.clientWidth) / 2;
    pane.scrollTop = (pane.scrollHeight - pane.clientHeight) / 2;
  }, [pageNaturalSize]);

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;

    let wheelCooldown = false;
    let wheelAcc = 0;
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        applyZoomCentered(prev => prev - e.deltaY * 0.002);
        return;
      }
      e.preventDefault();
      const wdy = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
      const isTrackpad =
        !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 50 || (typeof wdy === 'number' && e.deltaY !== 0 && Math.abs(wdy / e.deltaY) >= 2.4);
      const rawDelta = layout === 'horizontal' ? (e.deltaX || e.deltaY) : e.deltaY;
      // Mouse wheel: one notch = one page (classic paging). Trackpad: accumulate the many small
      // momentum events and flip only once the gesture has actually travelled far enough, so a
      // flick moves one page instead of skipping several.
      const delta = isTrackpad ? ((wheelAcc += rawDelta), wheelAcc) : rawDelta;
      if (wheelCooldown) return;
      const threshold = isTrackpad ? 140 : 12;
      if (Math.abs(delta) < threshold) return;
      wheelAcc = 0;
      wheelCooldown = true;
      setTimeout(() => { wheelCooldown = false; }, isTrackpad ? 260 : 220);
      setActivePage(prev => {
        const max = pageThumbs.length - 1;
        return Math.max(0, Math.min(max, prev + (delta > 0 ? 1 : -1)));
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [layout, pageThumbs.length, applyZoomCentered]);

  // Arrow keys step pages too, matching the Adobe Acrobat-style paging model.
  useEffect(() => {
    if (!modalActive) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft') return;
      const target = e.target as HTMLElement;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
      e.preventDefault();
      const forward = e.key === 'ArrowDown' || e.key === 'ArrowRight';
      setActivePage(prev => Math.max(0, Math.min(pageThumbs.length - 1, prev + (forward ? 1 : -1))));
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalActive, pageThumbs.length]);

  const scrollToPage = (index: number) => {
    setActivePage(Math.max(0, Math.min(pageThumbs.length - 1, index)));
  };

  // paged.js's page nodes aren't React elements, so which one is "active" (shown) has to be
  // applied as a plain DOM class rather than JSX props/conditional rendering.
  useEffect(() => {
    const pages = pagesRenderTargetRef.current?.querySelectorAll('.pagedjs_page');
    pages?.forEach((page, i) => {
      page.classList.toggle('pdf-active-page', i === activePage);
    });
  }, [activePage, pageThumbs]);

  if (!modalActive) return null;

  const handlePrint = async () => {
    // Guard against printing mid-pagination: window.print() reads whatever is currently
    // sitting in pagesRenderTargetRef, but paginate() only swaps the newly-built pages in
    // after its async preview() resolves. Clicking Export while a run is still in flight
    // (more likely on longer notes, since layout/measurement takes longer) printed stale or
    // empty page content - blank first page, missing title - even though the on-screen
    // preview went on to render correctly a moment later.
    if (isPaginating) {
      await new Promise<void>(resolve => {
        const check = () => {
          if (!isPaginatingRef.current) resolve();
          else requestAnimationFrame(check);
        };
        check();
      });
    }

    const flowrPdf = (window as any).flowrPdf;
    const isElectron = (window as any).__FLOWR_DESKTOP__ && flowrPdf?.exportPdf;

    if (!isElectron) {
      // A scrolled preview pane can offset/clip what Chrome paints in print even though
      // print CSS overrides overflow - reset scroll so the print origin is the content top.
      // window.print() blocks until the dialog closes, so restoring right after is safe.
      const pane = previewRef.current;
      const prevScroll = pane ? { top: pane.scrollTop, left: pane.scrollLeft } : null;
      if (pane) { pane.scrollTop = 0; pane.scrollLeft = 0; }
      window.print();
      if (pane && prevScroll) { pane.scrollTop = prevScroll.top; pane.scrollLeft = prevScroll.left; }
      return;
    }

    // Electron's webContents.printToPDF does NOT reliably apply @media print CSS (it can
    // rasterize hidden/on-screen state rather than the print stylesheet - a documented
    // Electron limitation, not something fixable from page CSS). So the export path renders
    // separate, unpaginated content into a dedicated hidden container, toggled visible via
    // an unconditional class (not a media query) right before printToPDF runs, and lets
    // Chromium's native print pagination (preferCSSPageSize + @page) lay it out - the same
    // engine that already proved correct mid-block splitting in the on-screen paged.js path.
    const exportEl = nativeExportRef.current;
    if (!exportEl) return;

    const contentHtml = blocksToExportHtml(blocks);
    const titleHtml = includeTitle ? `<h1 class="pdf-export-title">${escapeHtml(entityTitle)}</h1>` : '';
    exportEl.innerHTML = `${titleHtml}${contentHtml}`;

    // The app's print stylesheet has `@page { size; margin: 0 }` for the window.print()
    // path (paged.js page boxes carry their own 15mm margins). Electron's printToPDF honors
    // @page and that margin: 0 would override the `margins` option in electron/main.js,
    // printing content flush to the sheet edges. Append a per-export @page rule with the
    // SAME size and PAGE_MARGIN_MM as the preview's page boxes so Chromium gives every page
    // (first and subsequent) the preview's white margins; appended to <body> so it comes
    // after the React print <style> in document order and wins the @page cascade.
    const pageStyle = document.createElement('style');
    pageStyle.id = 'pdf-native-page-style';
    pageStyle.textContent = `@page { size: ${pageWidthMm}mm ${pageHeightMm}mm; margin: ${PAGE_MARGIN_MM}mm; }`;
    document.body.appendChild(pageStyle);

    document.documentElement.classList.add('pdf-exporting-root');
    document.body.classList.add('pdf-exporting');
    // Make sure the resolved faces (Libertinus Serif / DM Sans / DM Mono) are loaded before
    // printToPDF snapshots the container, then wait two frames so the browser actually
    // paints the now-visible export container - a single rAF can still race the paint.
    await Promise.resolve((document as any).fonts?.ready).catch(() => {});
    await nextPaint();
    await nextPaint();

    try {
      const result = await flowrPdf.exportPdf({
        defaultFileName: `${entityTitle || 'export'}.pdf`,
        pageWidthMicrons: pageWidthMm * 1000,
        pageHeightMicrons: pageHeightMm * 1000,
        // Electron paints the @page margin area with the window background color, so
        // main.js needs the export's own page background to make paddings match the sheet.
        pageBackground: readExportToken(`--export-page-bg-${theme}`),
      });
      if (result && !result.canceled && !result.filePath) {
        setPaginationError('PDF export failed - no file was saved.');
      }
    } finally {
      document.documentElement.classList.remove('pdf-exporting-root');
      document.body.classList.remove('pdf-exporting');
      pageStyle.remove();
      exportEl.innerHTML = '';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') closeModal();
  };

  // Native (Electron printToPDF) stylesheet: resolve the next/font vars to literal family
  // lists here too (the injected <style> lives in the live document, but printToPDF can
  // snapshot with vars unresolved; literal names match the preview exactly).
  const nativeSans = resolveFontFamily('sans');
  const nativeHeading = font === 'serif' ? resolveFontFamily('serif') : nativeSans;
  const nativeMono = resolveFontFamily('mono');
  const nativeHeadingLs = font === 'sans' ? '-0.015em' : '-0.005em';

  return createPortal(
    <>
      <style>{`
        /* paged.js renders every .pagedjs_page into this container up front (sizing/margins
           come from the @page rule we hand to the Previewer, so every page - incl. mid-block
           splits - matches), but the preview only ever shows one at a time: only .pdf-active-page
           is visible, toggled by the activePage effect below as the user pages through via the
           nav strip, wheel, or arrow keys. "Layout" (vertical/horizontal) no longer arranges a
           visible multi-page strip - it only picks which wheel axis pages (deltaY vs deltaX),
           since a single always-centered page can't overflow both pane axes at once the way a
           continuously scrollable strip could, which is what made both centering and the zoom
           controls fight every combination of zoom/layout/scroll position. */
        .pdf-pages-target .pagedjs_pages {
          display: flex;
        }
        .pdf-pages-target .pagedjs_page {
          display: none;
        }
        .pdf-pages-target .pagedjs_page.pdf-active-page {
          display: block;
        }
        .pdf-pages-target .pagedjs_page {
          box-shadow: 0 10px 40px rgba(0,0,0,0.25);
          flex-shrink: 0;
        }

        @media print {
          /* display:none (not visibility:hidden) so hidden elements contribute zero layout
             box - visibility:hidden keeps the app's full-page layout (sidebar, editor, etc.)
             occupying height/page area behind the modal, which prints as a leading blank page. */
          body > *:not(.pdf-modal-container) {
            display: none !important;
          }
          .pdf-modal-container {
            /* On screen this is a fixed, full-viewport flex box that centers the modal.
               All three of those properties break print for multi-page notes: inset-0's
               bottom pin clamps the box to one viewport of height, and flex centering then
               pushes the top of taller-than-viewport content ABOVE y=0 - so the title and
               first page sat above the print origin (blank first sheet, no title) while
               short notes, which fit inside one viewport, printed fine. */
            display: block !important;
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            right: auto !important;
            bottom: auto !important;
            width: 100% !important;
            height: auto !important;
            padding: 0 !important;
          }
          .pdf-modal-container > *:not(.pdf-modal-panel) {
            display: none !important;
          }
          /* The dialog chrome (title bar, page thumbnails, settings sidebar, zoom controls,
             footer actions) is screen-only; print renders just the paginated pages. */
          .pdf-modal-header,
          .pdf-modal-footer,
          .pdf-modal-thumbs,
          .pdf-modal-sidebar,
          .pdf-zoom-controls {
            display: none !important;
          }
          /* Ancestor containers clip by box geometry regardless of visibility - the modal
             panel, body row and preview pane are fixed-height/overflow:hidden|auto for
             on-screen use, which would silently truncate the exported PDF to whatever fit
             on screen. */
          /* The panel/body/preview wrappers must also drop flex in print - Chromium's print
             engine fragments content inside flex formatting contexts unreliably, and any
             leftover flex alignment can offset content. */
          .pdf-modal-panel {
            display: block !important;
            height: auto !important;
            overflow: visible !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
          }
          .pdf-modal-body,
          .pdf-modal-preview-wrap {
            display: block !important;
            position: static !important;
            height: auto !important;
            overflow: visible !important;
          }
          .pdf-preview-pane {
            display: block !important;
            height: auto !important;
            overflow: visible !important;
            padding: 0 !important;
          }
          .pdf-preview-pane > *:not(.pdf-zoom-outer) {
            display: none !important;
          }
          /* .pdf-zoom-outer's explicit width/height (set inline, in JS, from the current
             on-screen zoom level) and .pdf-zoom-wrapper's scale transform both exist purely
             so the preview's scrollbar tracks zoom correctly - neither should affect the
             actual print output, which must always be at the page's true, unscaled size
             regardless of whatever zoom % the preview happened to be at. */
          .pdf-zoom-outer {
            width: auto !important;
            height: auto !important;
            margin: 0 !important;
          }
          .pdf-zoom-wrapper {
            width: auto !important;
            height: auto !important;
            transform: none !important;
          }
          .pdf-pages-target {
            position: relative !important;
            transform: none !important;
          }
          .pdf-pages-target .pagedjs_pages {
            gap: 0 !important;
            /* Print is inherently a single vertical sheet feed regardless of the on-screen
               layout choice. display:flex itself (not just flex-direction) makes Chrome's
               real print engine treat break-after:page on the flex items as unreliable -
               it can drop/misplace page breaks, producing a blank leading sheet and content
               shifted off the first page. Plain block layout lets each .pagedjs_page's
               break-after map 1:1 to a physical sheet. */
            display: block !important;
          }
          /* On screen only the active page is displayed (.pdf-active-page); print must emit
             EVERY laid-out page, not just the one the user happened to be viewing. */
          .pdf-pages-target .pagedjs_page {
            display: block !important;
          }
          .pdf-pages-target .pagedjs_page {
            box-shadow: none !important;
            break-after: page;
            page-break-after: always;
            /* Browsers drop background colors on print by default; without this the
               dark theme's page background silently prints white. */
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
          .pdf-pages-target .pagedjs_page:last-child {
            break-after: auto;
            page-break-after: auto;
          }
          /* paged.js already sizes each .pagedjs_page box (incl. its margin boxes)
             from the @page rule we gave the Previewer, so the browser's own
             page box must add no extra size/margin of its own. */
          @page {
            size: ${cssPageSize};
            margin: 0;
          }
        }

        /* Electron's printToPDF doesn't reliably apply @media print (documented Electron
           limitation), so the native-export path can't rely on a media query to swap content
           in/out. This unconditional class is toggled by JS immediately before/after
           printToPDF runs instead. Un-paginated: Chromium's native print engine (invoked by
           printToPDF) paginates this content itself via @page below. */
        .pdf-native-export {
          display: none;
        }
        body.pdf-exporting > *:not(.pdf-native-export) {
          display: none !important;
        }
        /* Chromium paints the @page margin area with the canvas color derived from
           color-scheme (the app is color-scheme: dark in dark mode -> #121212 margins even
           for a light export, and root backgrounds do not cover the margin area). Force the
           export theme's color-scheme so the sheet margins match the page background
           (light export -> white margins; dark export -> dark margins). */
        html.pdf-exporting-root,
        body.pdf-exporting {
          color-scheme: ${theme === 'dark' ? 'dark' : 'light'} !important;
          background-color: ${readExportToken(`--export-page-bg-${theme}`)} !important;
        }
        body.pdf-exporting .pdf-native-export:not(#_) {
          display: block !important;
          position: static;
          color: ${readExportToken(`--export-text-${theme}`)};
          background-color: ${readExportToken(`--export-page-bg-${theme}`)};
          font-family: ${nativeSans};
          font-size: 16px;
          letter-spacing: -0.005em !important;
          line-height: 1.65;
          print-color-adjust: exact;
          -webkit-print-color-adjust: exact;
        }
        /* Keep headings with the text that follows them and avoid slicing rows/code/figures
           across sheets in Chromium's native print pagination (Electron printToPDF). The
           page margins themselves come from the per-export @page rule injected in handlePrint
           (same PAGE_MARGIN_MM as the paged.js preview/print page boxes). */
        body.pdf-exporting .pdf-native-export h1,
        body.pdf-exporting .pdf-native-export h2,
        body.pdf-exporting .pdf-native-export h3,
        body.pdf-exporting .pdf-native-export h1.pdf-export-title {
          break-after: avoid;
          page-break-after: avoid;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        body.pdf-exporting .pdf-native-export p {
          orphans: 3;
          widows: 3;
        }
        body.pdf-exporting .pdf-native-export pre,
        body.pdf-exporting .pdf-native-export blockquote,
        body.pdf-exporting .pdf-native-export .pdf-export-figure,
        body.pdf-exporting .pdf-native-export li {
          break-inside: avoid;
          page-break-inside: avoid;
        }
        ${buildContentCss('body.pdf-exporting .pdf-native-export', theme === 'dark', {
          headingFont: nativeHeading,
          monoFont: nativeMono,
          headingLetterSpacing: nativeHeadingLs,
        })}
      `}</style>

      {/* Hidden except during a native Electron export - see handlePrint / .pdf-exporting.
          The `body.pdf-exporting > *:not(...)` CSS rule hides body's direct children, so
          this must actually be one - the whole modal is portaled to document.body (below)
          specifically so this and .pdf-modal-container both land as direct body children,
          instead of nested under Shell/providers where display:none on an ancestor would
          kill this subtree regardless of its own display:block override. */}
      <div ref={nativeExportRef} className="pdf-native-export" />

      <div
        className="fixed inset-0 z-[200] flex items-center justify-center bg-overlay p-4 pdf-modal-container"
        onClick={closeModal}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-modal="true"
        aria-label="Export PDF"
      >
        <div
          className="pdf-modal-panel relative flex h-[80vh] w-full max-w-5xl flex-col overflow-hidden rounded-[16px] border border-[var(--bone-12)] bg-panel shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
          onClick={e => e.stopPropagation()}
        >
          {/* Title bar */}
          <div className="pdf-modal-header flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--bone-6)] px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <h2 className="shrink-0 font-display text-[18px] leading-none text-[var(--bone-100)]">Export PDF</h2>
              {entityTitle ? (
                <span className="truncate text-[12.5px] leading-none text-[var(--bone-60)]">{entityTitle}</span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
            >
              <X strokeWidth={2} className="h-4 w-4" />
            </button>
          </div>

          <div className="pdf-modal-body flex min-h-0 flex-1">
            {/* Page navigation strip - lists every laid-out page; click to jump straight to it.
                pageThumbs is just a length placeholder (paged.js's real .pagedjs_page nodes live
                outside React's tree), set once per pagination run when the page count becomes
                known - see the mount-swap step in the pagination effect above. */}
            <div className="pdf-modal-thumbs flex w-16 shrink-0 flex-col items-center gap-2 overflow-y-auto border-r border-[var(--bone-6)] bg-[var(--surface-nested)] py-3">
              {pageThumbs.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => scrollToPage(i)}
                  aria-label={`Page ${i + 1}`}
                  aria-current={activePage === i ? 'page' : undefined}
                  className={cn(
                    "flex aspect-[210/297] w-9 shrink-0 items-center justify-center rounded-[6px] border text-[10px] font-semibold transition-colors",
                    activePage === i
                      ? "border-[var(--bone-30)] bg-[var(--bone-10)] text-[var(--bone-100)]"
                      : "border-[var(--bone-10)] bg-[var(--bone-3)] text-[var(--bone-60)] hover:border-[var(--bone-30)] hover:text-[var(--bone-90)]"
                  )}
                  title={`Page ${i + 1}`}
                >
                  {i + 1}
                </button>
              ))}
            </div>

            {/* Preview Pane - centering comes from margin:auto on the child, NOT from
                items-center/justify-center on this container. Container-driven flex centering
                distributes overflow symmetrically past both edges, and scroll position can't go
                negative, so the start side (the page top when zoomed in) becomes permanently
                unreachable - "can scroll to the bottom but get stuck before the top". Auto
                margins center the child only when free space exists and resolve to zero once
                the child overflows, keeping the whole page reachable at any zoom. */}
            <div className="pdf-modal-preview-wrap relative flex min-w-0 flex-1">
              <div
                ref={previewRef}
                className="pdf-preview-pane relative flex flex-1 overflow-auto bg-[var(--bone-2)] p-8"
              >
                {isPaginating && !paginationError && (
                  <div className="pointer-events-none fixed inset-0 z-[205] flex items-center justify-center">
                    <div className="rounded-[12px] border border-[var(--bone-10)] bg-panel/90 px-3 py-1.5 text-[11px] text-[var(--bone-60)] shadow-[0_4px_12px_var(--popup-shadow-color)]">
                      Laying out pages…
                    </div>
                  </div>
                )}

                {paginationError && (
                  <div className="fixed inset-0 z-[205] flex items-center justify-center p-8">
                    <div className="max-w-md rounded-[12px] border border-[var(--tone-red-border)] bg-panel px-4 py-3 text-[12px] text-[var(--tone-red)] shadow-[0_4px_12px_var(--popup-shadow-color)]">
                      <p className="mb-1 font-semibold">Couldn't lay out the preview</p>
                      <p className="break-words text-[var(--bone-60)]">{paginationError}</p>
                    </div>
                  </div>
                )}

                {/* transform:scale() only affects paint, not layout - the outer box below stays
                    the page's true (unscaled) ~794x1123px size regardless of zoom, so the pane's
                    overflow:auto always thought it needed to scroll even when the visually
                    scaled-down page fit fine, and the scrollbar never adapted to zoom level.
                    Fixed by giving the outer box an explicit *scaled* width/height (so it
                    participates correctly in the pane's layout/scroll-size math) and putting the
                    transform on an inner element sized to the natural dimensions with
                    transform-origin: top left, the standard zoom-canvas pattern. Falls back to
                    unsized (old behavior) only before the first page has been measured. */}
                <div
                  ref={zoomOuterRef}
                  className="pdf-zoom-outer relative m-auto shrink-0"
                  style={pageNaturalSize ? { width: pageNaturalSize.w * zoom, height: pageNaturalSize.h * zoom } : undefined}
                >
                  <div
                    className="pdf-zoom-wrapper"
                    style={{
                      width: pageNaturalSize?.w,
                      height: pageNaturalSize?.h,
                      transform: `scale(${zoom})`,
                      transformOrigin: 'top left',
                    }}
                  >
                    <div
                      ref={pagesRenderTargetRef}
                      className="pdf-pages-target pointer-events-none select-none"
                    />
                  </div>
                </div>
              </div>

              {/* Zoom Controls - overlaid at the bottom center of the preview pane. It lives
                  in the non-scrolling wrapper (not inside the scroll pane) so it stays put
                  while the page scrolls/zooms and is unaffected by the pane's transform
                  context. */}
              <div className="pdf-zoom-controls absolute bottom-4 left-1/2 z-[210] flex h-9 -translate-x-1/2 items-center gap-0.5 rounded-[12px] border border-[var(--bone-12)] bg-panel/95 p-[3px] shadow-[0_4px_12px_var(--popup-shadow-color)] backdrop-blur-xl">
                <button
                  type="button"
                  onClick={() => applyZoomCentered(prev => prev - 0.1)}
                  aria-label="Zoom out"
                  title="Zoom Out"
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] active:bg-[var(--bone-15)]"
                >
                  <Minus className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
                <button
                  type="button"
                  onClick={() => applyZoomCentered(() => DEFAULT_ZOOM)}
                  className="flex h-7 min-w-[52px] items-center justify-center rounded-[8px] px-2 text-center text-[11.5px] font-medium text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                  title={`Reset Zoom to ${Math.round(DEFAULT_ZOOM * 100)}%`}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => applyZoomCentered(prev => prev + 0.1)}
                  aria-label="Zoom in"
                  title="Zoom In"
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] active:bg-[var(--bone-15)]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              </div>
            </div>

            {/* Sidebar Controls */}
            <aside className="pdf-modal-sidebar flex w-80 shrink-0 flex-col border-l border-[var(--bone-6)] bg-[var(--surface-nested)]">
              <div className="flex-1 space-y-5 overflow-y-auto p-5">
                <p className="text-[12.5px] leading-relaxed text-[var(--bone-60)]">
                  Export “{entityTitle}” to PDF with the settings below.
                </p>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 rounded-[12px] bg-[var(--bone-5)] px-3.5 py-2.5">
                    <span className="text-[12.5px] font-medium text-[var(--bone-90)]">Include title</span>
                    <Toggle checked={includeTitle} onChange={setIncludeTitle} size="sm" />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-[12px] bg-[var(--bone-5)] px-3.5 py-2.5">
                    <span className="text-[12.5px] font-medium text-[var(--bone-90)]">Landscape</span>
                    <Toggle checked={landscape} onChange={setLandscape} size="sm" />
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="block text-[12px] font-medium text-[var(--bone-60)]">Page size</span>
                  <Segmented
                    options={PAGE_SIZE_OPTIONS}
                    value={pageSize}
                    onChange={setPageSize}
                    ariaLabel="Page size"
                    className="w-full"
                  />
                </div>

                <div className="space-y-2">
                  <span className="block text-[12px] font-medium text-[var(--bone-60)]">Theme</span>
                  <Segmented
                    options={THEME_OPTIONS}
                    value={theme}
                    onChange={setTheme}
                    ariaLabel="Theme"
                    className="w-full"
                  />
                </div>

                <div className="space-y-2">
                  <span className="block text-[12px] font-medium text-[var(--bone-60)]">Font</span>
                  <Segmented
                    options={FONT_OPTIONS}
                    value={font}
                    onChange={setFont}
                    ariaLabel="Font"
                    className="w-full"
                  />
                </div>

                <div className="space-y-2">
                  <span className="block text-[12px] font-medium text-[var(--bone-60)]">Paging</span>
                  <Segmented
                    options={LAYOUT_OPTIONS}
                    value={layout}
                    onChange={setLayout}
                    ariaLabel="Paging direction"
                    className="w-full"
                  />
                </div>
              </div>
            </aside>
          </div>

          {/* Bottom action row */}
          <div className="pdf-modal-footer flex h-16 shrink-0 items-center justify-between gap-3 border-t border-[var(--bone-6)] px-5">
            <span className="text-[12px] text-[var(--bone-60)]">
              {pageThumbs.length} {pageThumbs.length === 1 ? 'page' : 'pages'}
              {pageSize === 'A4' ? (landscape ? ' · A4 landscape' : ' · A4 portrait') : pageSize === 'square' ? ' · Square' : ' · Presentation'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeModal}
                className="btn-cancel h-9 rounded-[12px] px-4 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePrint}
                disabled={isPaginating}
                className="btn-pop flex h-9 items-center justify-center gap-1.5 rounded-[12px] bg-[var(--brand-blue)] px-4 text-[13px] font-medium text-white hover:brightness-110 disabled:pointer-events-none disabled:opacity-50"
              >
                {isPaginating ? 'Preparing…' : 'Export PDF'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
}
