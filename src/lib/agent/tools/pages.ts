import * as vm from 'node:vm'
import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { errorResult, str, strArray } from './util'
import { normalizeWidgetDisplay } from '@/lib/widgets/surface'
import { getPageKit, pageKitCatalog, PAGE_KITS } from '@/lib/pages/pageKit'


/** Compile inline <script> blocks (no execution) so broken JS is rejected before it reaches the sandbox. */
export function checkScriptSyntax(html: string): string | null {
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi
  let m: RegExpExecArray | null
  let idx = 0
  while ((m = re.exec(html))) {
    idx++
    const src = m[1]
    if (!src.trim()) continue
    try {
      // Compile-only (never run): validates syntax of generated inline JS before storing the page/widget.
      new vm.Script(src, { filename: `inline-script-${idx}.js` })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return `${msg} (inline script #${idx})`
    }
  }
  return null
}

/**
 * Framed widgets already sit inside the app's own card (border + 12px padding). If the widget root also
 * draws a full card (background + border), the chat shows a double frame / outer strip. Reject that early
 * so follow-ups keep the same fresh, single-frame look as the original widget.
 */
export function validateWidgetFrame(code: string, surface: string): string | null {
  if (surface !== 'framed') return null
  const css = [...code.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n')
  if (!css) return null
  // The sandbox body must stay transparent; the host supplies the framed background.
  const bodyRule = /(?:^|\})\s*body\s*\{([^}]*)\}/i.exec(css)
  if (bodyRule) {
    const bg = /background(?:-color)?\s*:\s*([^;]+)/i.exec(bodyRule[1])?.[1] ?? ''
    if (bg && !/transparent|none|inherit|initial|unset/i.test(bg) && !/var\(--fr-ground\)|var\(--bg\)/i.test(bg)) {
      return 'Framed widgets already sit in the app card — keep body background transparent and do not paint an outer card inside the widget.'
    }
  }
  // Find the first real element after style/script blocks and inspect its own class/id rule.
  const withoutBlocks = code.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
  const rootTag = /<([a-z][\w-]*)([^>]*)>/i.exec(withoutBlocks)
  if (!rootTag) return null
  const attrs = rootTag[2]
  const cls = /class\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]?.split(/\s+/).filter(Boolean) ?? []
  const id = /id\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]
  const targets = [...cls.map((c) => `.${c}`), ...(id ? [`#${id}`] : [])]
  if (!targets.length) return null
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1].split(',').map((s) => s.trim())
    const decls = m[2]
    const isRootRule = selectors.some((sel) => targets.some((t) => sel === t || sel === `div${t}`))
    if (!isRootRule) continue
    if (/:hover|:focus|:active|::/i.test(m[1])) continue
    const hasCardBg = /background(?:-color)?\s*:\s*(?!transparent|none|inherit|initial|unset)/i.test(decls) && !/background\s*:\s*transparent/i.test(decls)
    const hasBorder = /(?:^|;)\s*border(?:-width|-style)?\s*:\s*(?!0\b|none\b|0px\b)[^;]+/i.test(decls)
    const hasRadiusOrPad = /border-radius\s*:|(?:^|;)\s*padding\s*:\s*[^;]*\d/i.test(decls)
    if (hasCardBg && hasBorder && hasRadiusOrPad) {
      return 'Framed widgets already sit in the app card — do not add a second outer card, border or background on the widget root. Start directly with the controls (like the first version) and keep the original surface/width on follow-ups.'
    }
  }
  return null
}

/**
 * Server-side design gate for Interactive Pages: rejects thin/unstyled/hardcoded-light pages so the
 * model retries with the Page Kit instead of shipping generic white boxes. Returns an actionable error.
 */
export function validatePageDesign(code: string): string | null {
  const scriptErr = checkScriptSyntax(code)
  if (scriptErr) return `JavaScript syntax error: ${scriptErr}. Fix the script and call the tool again.`
  if (code.length < 4000) {
    return `Page is too thin (${code.length} chars). Call page_kit({style}) first and build a full art-directed page from that starter (hero + 2–4 rich sections + real interactivity, usually 8–30 KB).`
  }
  if (!/<style[\s>]/i.test(code) || !/var\(--/i.test(code)) {
    return 'Page has no design-system styling. Call page_kit({style}) for a palette + CSS system, keep the Flowr tokens (var(--fr-ground), var(--fr-surface), var(--fr-ink), …) and inline a <style> block.'
  }
  if (/(?:^|\})\s*(?:html|body)[^{}]*\{[^}]*(?:background(?:-color)?\s*:\s*(?:#fff(?:fff)?\b|white\b|#f[0-9a-f]{3,5}\b))/i.test(code)) {
    return 'Page hardcodes a light (white/near-white) html/body background — it will look broken in the dark app. Use a theme-aware palette with :root and :root[data-theme="dark"] (see page_kit) so text and surfaces flip with Flowr.'
  }
  if (!/@media|clamp\(/i.test(code)) {
    return 'Page is not responsive: add @media breakpoints (e.g. 900px and 640px) and fluid type via clamp().'
  }
  const isFlowrPage = /name=["']flowr-style["']\s+content=["']flowr["']/i.test(code) || /--f-blue\s*:/.test(code)
  if (isFlowrPage && !/Crimson Text/i.test(code)) {
    return 'Flowr pages must use Crimson Text headings (weight 500, upright) for headings/titles (Flowr design system v7 palette) — call page_kit({style:"flowr"}) for the default Flowr system and keep its fonts and palette.'
  }
  if (!/DM Sans/i.test(code) || !/DM Mono/i.test(code)) {
    return 'Page is not using the Flowr design system typography — DM Sans for all body text and controls, DM Mono for code/meta labels (plus Crimson Text headings on Flowr pages). Call page_kit({style:"flowr"}) for the default Flowr system and keep its fonts and palette.'
  }
  // Headings are always upright — never italic (body <em> may stay italic).
  const italicInline = /<h[1-4]\b[^>]*style=["'][^"']*font-style\s*:\s*italic/i.test(code)
  let italicHeading = italicInline
  if (!italicHeading) {
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g
    let m: RegExpExecArray | null
    while ((m = ruleRe.exec(code))) {
      const selector = m[1]
      const decls = m[2]
      if (/\b(?:h[1-4]|\.display)\b/i.test(selector) && /font-style\s*:\s*italic/i.test(decls)) {
        italicHeading = true
        break
      }
    }
  }
  if (italicHeading) {
    return 'Headings must not be italic — Flowr headings are upright Crimson Text (font-style: normal). Remove font-style: italic from h1/h2/h3/.display rules or heading tags; only body <em> copy may be italic.'
  }
  // Selected pills/filters/toggles are one consistent state: solid #2A78D6 fill, white text.
  if (isFlowrPage) {
    for (const m of code.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1]
      const decls = m[2]
      if (/:hover|:focus|:active|::/i.test(selector)) continue
      if (!/(?:aria-pressed\s*=\s*["']true["']|\.active\b)/i.test(selector)) continue
      if (!/(?:\.chip\b|\.pill\b|\.seg\s+button\b|\.filter\b)/i.test(selector)) continue
      if (/(?:\.check\b|\.day\b)/i.test(selector)) continue
      if (/--f-blue-soft|rgba\(\s*42\s*,\s*120\s*,\s*214/i.test(decls) || /box-shadow\s*:[^;]*inset[^;]*(?:f-blue|#2a78d6)|border(?:-color)?\s*:[^;]*(?:f-blue|#2a78d6)|color\s*:\s*var\(--f-blue\)/i.test(decls)) {
        return 'Selected pills/filters/toggles must be a solid Flowr brand-blue fill (#2A78D6) with white text — never a translucent blue tint or blue outline-only active state. Use `.chip[aria-pressed="true"] { background: var(--f-blue); color: #FFFFFF; }` (see page_kit flowr).'
      }
      const bgBlue = /background(?:-color)?\s*:[^;]*(?:var\(--f-blue\)|#2a78d6)/i.test(decls)
      const whiteText = /(?:^|;)\s*color\s*:\s*(?:#fff(?:fff)?\b|white\b)/i.test(decls)
      if (!bgBlue || !whiteText) {
        return 'Selected pills/filters/toggles must be a solid Flowr brand-blue fill (#2A78D6) with white text — no neutral fill, translucent tint or outline-only active state. Use `.chip[aria-pressed="true"] { background: var(--f-blue); color: #FFFFFF; }` (see page_kit flowr).'
      }
    }
  }
  // Palette guard: Flowr blue is #2A78D6 only (links, primary buttons, focus) — no invented blues.
  const KNOWN_WRONG_BLUES = /#(?:7fb2f0|6aa4ff|2563eb|3b82f6|60a5fa|4a90e2|1d4ed8|4d7cff|5b8def|3b71ff)\b/i
  const knownBlue = KNOWN_WRONG_BLUES.exec(code)
  if (knownBlue) {
    return `Page uses a non-Flowr blue (${knownBlue[0]}). Flowr brand blue is #2A78D6 and is reserved for links, primary action buttons, selected pills/toggles and focus rings only — use #2A78D6 or monochrome ink/bone hairlines/dots (call page_kit({style:"flowr"}) and keep its palette).`
  }
  if (isFlowrPage) {
    // The kit's own variables are the source of truth — checking only that the font name appears somewhere
    // lets an edit swap --f-serif / --f-blue and still pass. Enforce the actual Flowr token values.
    const serifVars = [...code.matchAll(/--f-serif\s*:\s*([^;]+);/gi)].map((m) => m[1])
    if (serifVars.some((v) => !/Crimson Text/i.test(v))) {
      return 'Flowr pages must use Crimson Text headings for --f-serif (weight 500, upright). Do not swap the display face (e.g. Inter) on a Flowr page; use an alternate page kit with an explicit style marker if the user asks for a different look.'
    }
    const sansVars = [...code.matchAll(/--f-sans\s*:\s*([^;]+);/gi)].map((m) => m[1])
    if (sansVars.some((v) => !/DM Sans/i.test(v))) {
      return 'Flowr pages must keep DM Sans in --f-sans (body and controls). Restore the Flowr v7 font variables.'
    }
    const monoVars = [...code.matchAll(/--f-mono\s*:\s*([^;]+);/gi)].map((m) => m[1])
    if (monoVars.some((v) => !/DM Mono/i.test(v))) {
      return 'Flowr pages must keep DM Mono in --f-mono (code and meta labels). Restore the Flowr v7 font variables.'
    }
    const blueVars = [...code.matchAll(/--f-blue\s*:\s*([^;]+);/gi)].map((m) => m[1])
    if (blueVars.some((v) => !/#2A78D6\b/i.test(v))) {
      return 'Page uses a non-Flowr blue (--f-blue). Flowr pages must keep --f-blue: #2A78D6 (brand blue, reserved for links/primary actions/selected pills/focus). Do not recolor the variable to purple or another blue.'
    }
    const warmVars = [...code.matchAll(/--f-warm\s*:\s*([^;]+);/gi)].map((m) => m[1])
    if (warmVars.some((v) => !/#(?:e48921|fa6a2b)\b/i.test(v))) {
      return 'Flowr pages must keep --f-warm on the warm accent (#e48921 dark / #FA6A2B light). Use an alternate page kit for a different accent colour.'
    }
    if (/text-transform\s*:\s*uppercase/i.test(code)) {
      return 'Flowr pages never use ALL-CAPS small headers — section labels and table headers are sentence case DM Sans 500/600 (Flowr design system v7). Remove text-transform: uppercase and keep sentence case.'
    }
    for (const hm of code.matchAll(/#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g)) {
      const hex = hm[0].toLowerCase()
      if (hex === '#2a78d6') continue
      const full = hex.length === 4 ? '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3] : hex
      const r = parseInt(full.slice(1, 3), 16)
      const g = parseInt(full.slice(3, 5), 16)
      const bl = parseInt(full.slice(5, 7), 16)
      // Blue-dominant accent colors (not neutral ink/bone greys, not Flowr blue) are rejected.
      if (bl > r + 28 && bl > g + 18 && bl - Math.min(r, g) > 40) {
        return `Page uses a non-Flowr blue (${hex}). Flowr brand blue is #2A78D6 and is reserved for links, primary action buttons, selected pills/toggles and focus rings only — remove other blue hues and use monochrome ink/bone tokens for charts, progress and decoration.`
      }
    }
  }
  return null
}

/** Max widget source sent to the chat renderer (5g security baseline). */
export const MAX_WIDGET_CHARS = 100_000

export interface WidgetArgs {
  title: string
  widget_code: string
}

/**
 * Slice 5g — inline widgets and interactive pages.
 * `render_widget` draws an HTML fragment / SVG inline in the chat (persisted in the turn meta);
 * list/read/create/update_page manage `.page.html` pages in the vault.
 */
export function pageTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'render_widget',
      description:
        "Insert an inline Flowr visual in chat: diagram, chart, mockup, calculator, tracker, quiz, game or simulation. Don't use for plain text. No header/title/outer card inside — the host adds only a hover menu. surface: \"bare\" = transparent floating SVG/diagram (no padding); \"framed\" = host app card with 12px padding (never draw another outer card, border or body background); \"canvas\" = fixed-height stage 240–560. width: compact ≤380 | wide ≤680 | full. Keep ≤520px tall, 13px body, flat Flowr tokens only (--fr-* / legacy vars; no hex/rgb/named colors, gradients, shadows or emoji), no fixed positioning, no network, no inner <h1>. widget_code: SVG starting with <svg> or HTML fragment without html/head/body. window.widget.storage.get/set/delete/list persists state (≤60 KB, await); window.sendPrompt(text) on real user clicks only; window.openLink(url). Read the interactive-pages skill first. When revising a widget in this chat, keep its surface, width and root structure unless the user asks to change them; do NOT call read_skill or any other tool first on a widget follow-up — call render_widget directly. Never paste code or args in the reply.",
      parameters: {
        type: 'object',
        required: ['title', 'widget_code'],
        properties: {
          title: { type: 'string', description: 'Short snake_case id for the menu.' },
          widget_code: { type: 'string', description: 'SVG (starts with <svg) or an HTML fragment (no doctype/html/head/body).' },
          surface: { type: 'string', enum: ['auto', 'framed', 'bare', 'canvas'], description: 'auto | framed (app card) | bare (transparent floating) | canvas (fixed stage).' },
          width: { type: 'string', enum: ['compact', 'wide', 'full'], description: 'compact ≤380 | wide ≤680 (default) | full.' },
          height: { type: 'number', description: 'Canvas height px (240–560).' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const title = str(args, 'title')?.trim() || 'widget'
        const code = typeof args.widget_code === 'string' ? args.widget_code : ''
        if (!code.trim()) return errorResult('widget_code is required.')
        if (code.length > MAX_WIDGET_CHARS) {
          return errorResult(`widget_code is too large (${code.length} chars; limit ${MAX_WIDGET_CHARS}). Simplify the widget or save it as a page with create_page.`)
        }
        if (!/^\s*(?:<svg[\s>]|<[a-z!/])/i.test(code)) {
          return errorResult('widget_code must be an SVG starting with <svg or an HTML fragment.')
        }
        const syntaxErr = checkScriptSyntax(code)
        if (syntaxErr) {
          return errorResult(`Widget JavaScript syntax error: ${syntaxErr}. Fix the script (escape quotes carefully, no stray backslashes) and call render_widget again.`)
        }
        const display = normalizeWidgetDisplay({ surface: args.surface, width: args.width, height: args.height, code })
        const frameErr = validateWidgetFrame(code, display.surface)
        if (frameErr) return errorResult(`${frameErr} (Widget not rendered — fix it and call render_widget again.)`)
        const shown = display.surface === 'canvas' ? `${display.surface} ${display.height}px tall` : display.surface
        return `Widget "${title}" rendered as ${shown} (${display.width}, ${code.length} chars). It is now visible in the chat — do not repeat its code in your answer; continue with a short explanation.`
      },
    },
    {
      name: 'page_kit',
      description:
        "Return the Page Kit starter (CSS + HTML). Call before create_page or a full page rewrite. Default style: \"flowr\". Other kits only for an explicit style request. Read the interactive-pages skill first. Styles: " +
        PAGE_KITS.map((k) => `${k.id}${k.id === 'flowr' ? ' (DEFAULT)' : ''}`).join(' · ') +
        '.',
      parameters: {
        type: 'object',
        properties: {
          style: { type: 'string', description: 'flowr (DEFAULT) | aurora | editorial | brutal | terminal | paper | candy | swiss; omit to list.' },
        },
        additionalProperties: false,
      },
      parallelSafe: true,
      resultCapChars: 60_000,
      async execute(args) {
        const style = str(args, 'style')?.trim()
        if (!style) {
          return `Flowr Page Kit catalog — call page_kit({style:"flowr"}) for the DEFAULT Flowr design system starter, or another id only for an explicitly requested alternate look:\n${pageKitCatalog()}`
        }
        const kit = getPageKit(style)
        if (!kit) {
          return errorResult(`Unknown page kit "${style}". Available: ${PAGE_KITS.map((k) => k.id).join(', ')}.\n${pageKitCatalog()}`)
        }
        return [
          `PAGE KIT: ${kit.name} (style: ${kit.id})`,
          `VIBE: ${kit.vibe}`,
          `BEST FOR: ${kit.bestFor.join(', ')}`,
          `SIGNATURE ELEMENTS: ${kit.signature.join(' · ')}`,
          `AVOID: ${kit.avoid}`,
          '',
          'STARTER HTML — keep the palette variables, typography, atmosphere and layout classes; replace the demo content with the real page for the user (adapt sections, data, interactivity, persistence). Do not ship the starter unchanged and do not flatten it into plain cards.',
          kit.starter,
        ].join('\n')
      },
    },
    {
      name: 'list_pages',
      description: 'List the interactive pages (.page.html) in the vault: id, title and path.',
      parameters: { type: 'object', properties: {} },
      parallelSafe: true,
      async execute() {
        const pages = await repo.listPages()
        if (!pages.length) return 'No interactive pages yet. Create one with create_page.'
        return pages.map((p, i) => `${i + 1}. ${p.title} — id: ${p.id} · ${p.path}`).join('\n')
      },
    },
    {
      name: 'read_page',
      description: 'Read an interactive page: its full HTML code, title, path and version. Pass the page id (or vault path).',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string', description: 'Page id (p_…) or vault path ending in .page.html.' } },
      },
      parallelSafe: true,
      resultCapChars: 120_000,
      async execute(args) {
        const id = str(args, 'id')?.trim()
        if (!id) return errorResult('id is required.')
        try {
          const page = await repo.readPage(id)
          return `Page "${page.title}" (${page.id}) · ${page.path}\nVersion: ${page.version}\nUpdated: ${page.updated}\n\n${page.code}`
        } catch (e) {
          return errorResult(e instanceof Error ? e.message : String(e))
        }
      },
    },
    {
      name: 'create_page',
      description:
        "Create a saved interactive page (.page.html) in the vault. First read_skill(\"interactive-pages\") and get page_kit({style:\"flowr\"}) (or the explicitly requested kit); build a distinctive, sparse designed page from it. Validation rejects thin or off-design pages.",
      parameters: {
        type: 'object',
        required: ['title', 'code'],
        properties: {
          title: { type: 'string', description: 'Page title shown in the sidebar.' },
          code: { type: 'string', description: 'HTML fragment or full HTML document (≤ 500 KB).' },
          parent_path: { type: 'string', description: 'Folder under notes/ (default "notes").' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const title = str(args, 'title')?.trim() ?? ''
        const code = typeof args.code === 'string' ? args.code : ''
        if (!title) return errorResult('title is required.')
        if (!code.trim()) return errorResult('code is required.')
        const designErr = validatePageDesign(code)
        if (designErr) return errorResult(`${designErr} (Page not created — fix it and call create_page again.)`)
        try {
          const page = await repo.createPage({ title, code, ...(str(args, 'parent_path') ? { parentPath: str(args, 'parent_path') } : {}) })
          return `Created page "${page.title}" — id: ${page.id}, path: ${page.path}. Open it from the sidebar (notes folder).`
        } catch (e) {
          return errorResult(e instanceof Error ? e.message : String(e))
        }
      },
    },
    {
      name: 'update_page',
      description:
        "Update an interactive page. Prefer edits:[{find,replace}] (exact find; the full edited result is design-validated). A full code rewrite needs base_version from read_page. title renames. On a small follow-up do not call read_skill or page_kit again — read_page once, update_page, then stop; do not list_pages or re-read after success.",
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Page id (p_…) or vault path.' },
          title: { type: 'string', description: 'New title (renames the page file).' },
          edits: {
            type: 'array',
            items: { type: 'object', properties: { find: { type: 'string' }, replace: { type: 'string' } }, required: ['find', 'replace'] },
            description: 'Find/replace edits applied in order (preferred).',
          },
          code: { type: 'string', description: 'Full new HTML code (requires base_version).' },
          base_version: { type: 'string', description: 'Version returned by read_page; guards a full rewrite.' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const id = str(args, 'id')?.trim()
        if (!id) return errorResult('id is required.')
        const editsRaw = Array.isArray(args.edits) ? (args.edits as Array<Record<string, unknown>>) : undefined
        const edits = editsRaw?.map((e) => ({ find: String(e.find ?? ''), replace: String(e.replace ?? '') }))
        const code = typeof args.code === 'string' ? args.code : undefined
        const baseVersion = str(args, 'base_version')
        const title = str(args, 'title')
        if (!edits?.length && code === undefined && title === undefined) return errorResult('Pass edits, code (+ base_version) or title.')
        if (code !== undefined) {
          const designErr = validatePageDesign(code)
          if (designErr) return errorResult(`${designErr} (Page not updated — fix it and call update_page again.)`)
        } else if (edits?.length) {
          // Edits are the preferred path, so they must go through the same design gate as a full rewrite.
          // Otherwise a follow-up can silently replace Crimson Text / palette tokens and bypass every rule.
          try {
            const cur = await repo.readPage(id)
            let preview = cur.code
            for (const edit of edits) {
              if (!edit.find) return errorResult('each edit needs a non-empty find string')
              if (!preview.includes(edit.find)) break // let repo.updatePage report the stale find
              preview = preview.replace(edit.find, edit.replace)
            }
            const designErr = validatePageDesign(preview)
            if (designErr) return errorResult(`${designErr} (Page not updated — fix the edit and call update_page again.)`)
          } catch (e) {
            return errorResult(e instanceof Error ? e.message : String(e))
          }
        }
        try {
          const page = await repo.updatePage(id, {
            ...(title ? { title } : {}),
            ...(edits?.length ? { edits } : {}),
            ...(code !== undefined ? { code } : {}),
            ...(baseVersion ? { baseVersion } : {}),
          })
          return `Updated page "${page.title}" (${page.id}) · ${page.path} · version ${page.version}.`
        } catch (e) {
          return errorResult(e instanceof Error ? e.message : String(e))
        }
      },
    },
  ]
}