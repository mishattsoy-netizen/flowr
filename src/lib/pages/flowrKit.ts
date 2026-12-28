/**
 * Flowr page system — the default design system for Interactive Pages.
 *
 * Every shipped preset and the default `flowr` page kit share this one CSS foundation:
 * - Typography (Flowr v7): Crimson Text 500 for headings/titles (600 rare emphasis), DM Sans 400 for
 *   every body text/control, DM Mono for code, URLs and small meta labels.
 * - Palette (dark app default): ground #141413 / surface #181817 / surface-strong #1F1F1E / panel #2A2A28,
 *   ink #eeeee8, bone-70 secondary, bone-60 muted minimum; light app palette uses #ebebeb / #e7e7e7.
 *   #2A78D6 brand blue ONLY for links, primary action buttons, selected pills/toggles and focus rings.
 *   Accent #e48921 (light #FA6A2B) at most ONE moment per page. Green/amber/red only for real status.
 * - Flat mono cards (surface + 1px rule hairline, radius 12, no shadow), rounded-square pills (6-8px),
 *   sentence-case DM Sans small headers (never ALL CAPS), dark notes checklists (blue fill + white tick).
 * - Layout: masthead, libertinus display hero + DM Sans deck, hairline rules, 12-column bento, quiet cards,
 *   notes tables, custom checks, progress lines — consistent with the Flowr app and PDFs.
 */

export const FLOWR_PAGE_CSS = `
:root {
  /* Flowr app design system v7 — light variant (app light theme). Dark is below via data-theme. */
  --f-paper: #ebebeb; --f-panel: #e7e7e7; --f-panel-strong: #e1e1e1; --f-pop: #e0e0e2;
  --f-ink: #242423; --f-soft: rgba(0, 0, 0, 0.70); --f-mute: rgba(0, 0, 0, 0.60); --f-faint: rgba(0, 0, 0, 0.30);
  --f-line: rgba(0, 0, 0, 0.10); --f-line-strong: rgba(0, 0, 0, 0.15);
  --f-fill: rgba(0, 0, 0, 0.06); --f-fill-strong: rgba(0, 0, 0, 0.15);
  --f-blue: #2A78D6; --f-blue-soft: rgba(42, 120, 214, 0.22);
  --f-warm: #FA6A2B;
  --f-ok: #22C55E; --f-warn: #D9A441; --f-bad: #CC3925;
  --f-serif: 'Crimson Text', Georgia, 'Times New Roman', serif;
  --f-sans: 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --f-mono: 'DM Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace;
  --f-radius: 12px; --f-radius-sm: 8px; --f-radius-chip: 6px; --f-max: 1060px;
}
:root[data-theme="dark"] {
  /* Flowr app design system v7 — dark app default. */
  --f-paper: #141413; --f-panel: #181817; --f-panel-strong: #1F1F1E; --f-pop: #2A2A28;
  --f-ink: #eeeee8; --f-soft: rgba(233, 233, 226, 0.70); --f-mute: rgba(233, 233, 226, 0.60); --f-faint: rgba(233, 233, 226, 0.30);
  --f-line: rgba(233, 233, 226, 0.10); --f-line-strong: rgba(233, 233, 226, 0.15);
  --f-fill: rgba(233, 233, 226, 0.06); --f-fill-strong: rgba(233, 233, 226, 0.15);
  --f-blue: #2A78D6; --f-blue-soft: rgba(42, 120, 214, 0.22);
  --f-warm: #e48921;
  --f-ok: #22C55E; --f-warn: #D9A441; --f-bad: #CC3925;
}
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background-color: var(--f-paper); color: var(--f-ink);
  font-family: var(--f-sans); font-weight: 400; font-size: 16px; line-height: 1.55; letter-spacing: -0.005em;
  -webkit-font-smoothing: antialiased;
}
.page { max-width: var(--f-max); margin: 0 auto; padding: 0 28px 72px; }
a { color: var(--f-blue); text-decoration: none; text-underline-offset: 3px; }
a:hover { text-decoration: underline; text-decoration-thickness: 1px; }
:focus-visible { outline: 2px solid var(--f-blue); outline-offset: 2px; border-radius: 4px; }
.masthead {
  display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
  padding: 18px 0 12px; border-bottom: 1px solid var(--f-line);
  font-family: var(--f-mono); font-size: 11px; letter-spacing: 0.06em; color: var(--f-mute);
}
.masthead strong { font-family: var(--f-serif); font-size: 20px; letter-spacing: 0; font-weight: 500; color: var(--f-ink); }
.masthead nav { display: flex; gap: 14px; flex-wrap: wrap; }
.masthead nav a { font-family: var(--f-sans); font-size: 12px; font-weight: 500; color: var(--f-soft); text-decoration: none; }
.masthead nav a:hover { color: var(--f-ink); }
.hero { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.7fr); gap: 36px; align-items: end; padding: 46px 0 30px; border-bottom: 1px solid var(--f-line); }
.hero.solo { grid-template-columns: minmax(0, 1fr); }
h1.display {
  font-family: var(--f-serif); font-weight: 500; font-size: clamp(38px, 4.6vw, 52px); line-height: 1.18;
  letter-spacing: 0; margin: 0 0 16px; text-wrap: balance;
}
h1.display em { font-style: normal; font-weight: 600; color: var(--f-warm); }
h2 em, h3 em { font-style: normal; font-weight: 600; color: inherit; }
em { font-style: italic; }
.deck { font-family: var(--f-sans); font-weight: 400; font-size: clamp(17px, 2vw, 19px); line-height: 1.55; letter-spacing: -0.005em; color: var(--f-soft); max-width: 62ch; margin: 0; }
.cta-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 36px; padding: 0 16px;
  border-radius: var(--f-radius-sm); border: 0; background: var(--f-fill); color: var(--f-ink);
  font: inherit; font-family: var(--f-sans); font-size: 14px; font-weight: 500; cursor: pointer; text-decoration: none;
  transition: background 160ms ease, color 160ms ease;
}
.btn:hover { background: var(--f-fill-strong); text-decoration: none; }
.btn.primary { background: var(--f-blue); color: #FFFFFF; }
.btn.primary:hover { background: color-mix(in srgb, var(--f-blue) 88%, #000); }
.hero-aside { border-left: 2px solid var(--f-line-strong); padding-left: 16px; }
.hero-aside .big { font-family: var(--f-sans); font-weight: 500; font-size: 46px; line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.hero-aside p { margin: 8px 0 0; font-size: 13px; color: var(--f-mute); max-width: 26ch; }
.meta-row { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 18px; font-family: var(--f-mono); font-size: 11px; letter-spacing: 0.06em; color: var(--f-mute); }
.meta-row b { font-weight: 400; color: var(--f-ink); }
.section { margin-top: 34px; }
.section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; margin-bottom: 12px; }
.section-head h2 { font-family: var(--f-serif); font-weight: 500; font-size: clamp(24px, 2.8vw, 28px); line-height: 1.3; letter-spacing: 0; margin: 0; }
.section-head .label { margin: 0; }
.label { font-family: var(--f-sans); font-size: 11px; font-weight: 500; letter-spacing: 0.02em; color: var(--f-mute); }
.grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 14px; }
.span-12 { grid-column: span 12; } .span-8 { grid-column: span 8; } .span-7 { grid-column: span 7; }
.span-6 { grid-column: span 6; } .span-5 { grid-column: span 5; } .span-4 { grid-column: span 4; } .span-3 { grid-column: span 3; }
.card {
  background: var(--f-panel); border: 1px solid var(--f-line); border-radius: var(--f-radius); padding: 18px 20px;
  transition: background 160ms ease;
}
.card:hover { background: var(--f-panel-strong); }
.card h3 { font-family: var(--f-serif); font-size: 17px; font-weight: 500; line-height: 1.35; letter-spacing: 0; margin: 0 0 6px; }
.card p { margin: 0; font-size: 14px; line-height: 1.55; color: var(--f-soft); }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1px; background: var(--f-line); border: 1px solid var(--f-line); border-radius: var(--f-radius); overflow: hidden; }
.kpi { background: var(--f-paper); padding: 16px 18px 15px; }
.kpi .label { display: block; margin-bottom: 7px; }
.kpi .val { font-size: 32px; font-weight: 500; letter-spacing: -0.035em; line-height: 1; font-variant-numeric: tabular-nums; }
.kpi .val small { font-size: 14px; font-weight: 400; color: var(--f-mute); letter-spacing: 0; }
.kpi .delta { display: inline-flex; align-items: center; gap: 4px; margin-top: 7px; font-family: var(--f-mono); font-size: 11px; color: var(--f-mute); }
.kpi .delta.up, .kpi .delta.down { color: var(--f-mute); }
.stat-big { font-family: var(--f-sans); font-weight: 500; font-size: 38px; line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.progress { height: 5px; border-radius: 3px; background: color-mix(in srgb, var(--f-ink) 9%, transparent); overflow: hidden; margin-top: 10px; }
.progress > i { display: block; height: 100%; border-radius: 3px; background: var(--f-ink); transition: width 220ms ease; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: inline-flex; align-items: center; height: 24px;
  font-family: var(--f-sans); font-size: 12px; font-weight: 500; letter-spacing: 0; padding: 0 10px;
  border-radius: var(--f-radius-chip); border: 0; background: var(--f-fill); color: var(--f-ink); cursor: pointer;
  transition: background 140ms ease;
}
.chip:hover { background: var(--f-fill-strong); }
.chip[aria-pressed="true"], .chip.active { background: var(--f-blue-soft); color: var(--f-ink); box-shadow: inset 0 0 0 1px var(--f-blue); }
.checklist { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
.check {
  display: flex; align-items: flex-start; gap: 10px; padding: 9px 2px; border: 0; background: transparent;
  border-bottom: 1px solid var(--f-line); font: inherit; font-family: var(--f-sans); font-size: 14px; color: var(--f-ink);
  text-align: left; cursor: pointer; width: 100%;
}
.check:last-child { border-bottom: 0; }
.check .box {
  width: 18px; height: 18px; border-radius: 5px; border: 1.7px solid var(--f-faint); flex: none; margin-top: 2px;
  display: grid; place-items: center; color: #FFFFFF; transition: background 140ms ease, border-color 140ms ease;
}
.check .box svg { width: 11px; height: 11px; opacity: 0; }
.check[aria-pressed="true"] .box { background: var(--f-blue); border-color: var(--f-blue); }
.check[aria-pressed="true"] .box svg { opacity: 1; }
.check[aria-pressed="true"] .txt { color: var(--f-mute); text-decoration: line-through; }
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.list li { display: flex; gap: 12px; align-items: baseline; padding: 10px 0; border-bottom: 1px solid var(--f-line); font-size: 14px; }
.list li:last-child { border-bottom: 0; }
.list li .t { font-family: var(--f-mono); font-size: 11px; color: var(--f-mute); min-width: 46px; letter-spacing: 0.04em; }
.list li .title { flex: 1; }
.list li .tag { font-family: var(--f-sans); font-size: 11px; font-weight: 500; letter-spacing: 0; color: var(--f-mute); }
.table { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--f-line); border-radius: var(--f-radius); overflow: hidden; font-size: 14px; }
.table th {
  text-align: left; font-family: var(--f-sans); font-size: 12px; font-weight: 600; letter-spacing: 0;
  color: var(--f-ink); padding: 9px 12px; background: var(--f-fill); border-bottom: 1px solid var(--f-line);
}
.table td { padding: 9px 12px; border-bottom: 1px solid color-mix(in srgb, var(--f-ink) 6%, transparent); vertical-align: top; }
.table tr:last-child td { border-bottom: 0; }
.table .num { text-align: right; font-family: var(--f-sans); font-weight: 500; font-variant-numeric: tabular-nums; }
.table td.num { font-family: var(--f-sans); }
.pill {
  display: inline-flex; align-items: center; gap: 5px; height: 24px;
  font-family: var(--f-sans); font-size: 12px; font-weight: 500; letter-spacing: 0; padding: 0 9px;
  border-radius: var(--f-radius-chip); border: 0; background: var(--f-fill); color: var(--f-ink);
}
.quote { margin: 24px 0 0; padding: 2px 0 2px 14px; border-left: 2px solid var(--f-line-strong); }
.quote p { font-family: var(--f-sans); font-weight: 400; font-size: 18px; line-height: 1.6; font-style: normal; margin: 0; color: var(--f-soft); }
.quote footer { margin-top: 9px; font-family: var(--f-mono); font-size: 11px; letter-spacing: 0.06em; color: var(--f-mute); }
.chart { width: 100%; height: auto; display: block; margin-top: 8px; }
.bars { display: flex; align-items: flex-end; gap: 8px; height: 110px; margin-top: 12px; }
.bars i { flex: 1; border-radius: 4px 4px 2px 2px; background: var(--f-ink); opacity: 0.78; min-height: 6px; transition: height 200ms ease; }
.bars.labels { border-bottom: 1px solid var(--f-line); }
.week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; }
.day { border: 1px solid var(--f-line); border-radius: var(--f-radius); background: var(--f-panel); padding: 12px 11px; min-height: 158px; display: flex; flex-direction: column; gap: 8px; }
.day.today { border-color: var(--f-blue); box-shadow: inset 0 0 0 1px var(--f-blue); }
.day .dow { display: flex; align-items: baseline; justify-content: space-between; font-family: var(--f-mono); font-size: 11px; letter-spacing: 0.06em; color: var(--f-mute); }
.day .dow b { font-family: var(--f-sans); font-size: 22px; font-weight: 500; letter-spacing: -0.02em; color: var(--f-ink); font-variant-numeric: tabular-nums; }
.day.today .dow b { color: var(--f-ink); }
.day ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; line-height: 1.4; flex: 1; }
.day li { padding-left: 10px; position: relative; color: var(--f-soft); }
.day li::before { content: ""; position: absolute; left: 0; top: 6px; width: 4px; height: 4px; border-radius: 50%; background: var(--f-mute); }
.day .foot { font-family: var(--f-mono); font-size: 11px; letter-spacing: 0.06em; color: var(--f-mute); border-top: 1px solid var(--f-line); padding-top: 6px; }
.seg { display: flex; gap: 3px; background: var(--f-fill); border-radius: 10px; padding: 3px; width: fit-content; }
.seg button { border: 0; background: transparent; color: var(--f-mute); font-family: var(--f-sans); font-size: 12px; font-weight: 500; letter-spacing: 0; padding: 6px 11px; border-radius: 8px; cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--f-fill-strong); color: var(--f-ink); }
.form-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
.input {
  flex: 1; min-width: 180px; height: 36px; padding: 0 12px; border-radius: var(--f-radius-sm); border: 1px solid var(--f-line-strong);
  background: transparent; color: var(--f-ink); font: inherit; font-family: var(--f-sans); font-size: 14px;
}
.input::placeholder { color: var(--f-faint); }
code, .note { font-family: var(--f-mono); font-size: 12px; color: var(--f-soft); letter-spacing: 0; }
.note { background: var(--f-fill); padding: 1px 4px; border-radius: 4px; }
.footer { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 44px; padding-top: 12px; border-top: 1px solid var(--f-line); font-family: var(--f-mono); font-size: 11px; letter-spacing: 0.06em; color: var(--f-mute); }
@media (max-width: 900px) {
  .hero { grid-template-columns: 1fr; padding-top: 38px; gap: 22px; }
  .hero-aside { border-left: 0; border-top: 1px solid var(--f-line); padding: 14px 0 0; }
  .span-8, .span-7, .span-6, .span-5, .span-4, .span-3 { grid-column: span 12; }
  .week { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .page { padding: 0 16px 48px; }
  h1.display { font-size: 34px; }
  .week { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .masthead nav { display: none; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`

export interface FlowrShellOpts {
  title: string
  template?: string
  body: string
  script?: string
  extraCss?: string
}

/** Wrap body markup in the shared Flowr page document (fonts, tokens, CSS, optional script). */
export function flowrShell(opts: FlowrShellOpts): string {
  const meta = opts.template ? `\n<meta name="flowr-template" content="${opts.template}">` : ''
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="flowr-style" content="flowr">${meta}
<title>${opts.title}</title>
<style>${FLOWR_PAGE_CSS}${opts.extraCss ? `\n${opts.extraCss}` : ''}</style>
</head>
<body>
${opts.body}${opts.script ? `\n<script>\n${opts.script}\n</script>` : ''}
</body>
</html>
`
}

const CHECK_SVG = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 6.5l2.5 2.5L10 3"/></svg>'

/* ───────────────────────── Flowr kit starter (non-preset pages) ───────────────────────── */
const FLOWR_STARTER_BODY = `
<div class="page">
  <header class="masthead">
    <strong>Flowr</strong>
    <nav><a href="#overview">Overview</a><a href="#details">Details</a><a href="#plan">Plan</a></nav>
    <span>Interactive page</span>
  </header>

  <section class="hero">
    <div>
      <h1 class="display">A page with room to <em>think.</em></h1>
      <p class="deck">The Flowr page system: Crimson Text headings, DM Sans reading text, DM Mono meta labels, hairline rules and quiet surfaces. Replace this copy with the real subject, data and actions.</p>
      <div class="meta-row"><span>Updated <b>today</b></span><span>Reading time <b>4 min</b></span><span>Saved in <b>your vault</b></span></div>
    </div>
    <aside class="hero-aside">
      <div class="big" id="heroPct">64%</div>
      <p>of this week's plan done — ticks below persist between visits.</p>
    </aside>
  </section>

  <section class="section" id="overview">
    <div class="section-head"><h2>At a glance</h2><span class="label">01 / Overview</span></div>
    <div class="kpis">
      <div class="kpi"><span class="label">Primary metric</span><div class="val">42<small> / week</small></div><span class="delta up">▲ +12% vs last week</span></div>
      <div class="kpi"><span class="label">Second metric</span><div class="val">18h<small> 30m</small></div><span class="delta">steady</span></div>
      <div class="kpi"><span class="label">Progress</span><div class="val">72<small>%</small></div><span class="delta">4 of 6 closed</span></div>
      <div class="kpi"><span class="label">Streak</span><div class="val">9<small> days</small></div><span class="delta up">▲ personal best</span></div>
    </div>
  </section>

  <section class="section grid" id="details">
    <article class="card span-8">
      <span class="label">Signal</span>
      <h3>Trend over the last seven days</h3>
      <p>Replace this SVG with a real chart, diagram or visual for the subject.</p>
      <svg class="chart" viewBox="0 0 520 150" role="img" aria-label="Trend line">
        <g stroke="var(--f-line)" stroke-width="1"><line x1="0" y1="36" x2="520" y2="36"/><line x1="0" y1="86" x2="520" y2="86"/><line x1="0" y1="136" x2="520" y2="136"/></g>
        <path d="M0,118 C60,104 95,112 140,96 C195,78 230,92 280,74 C335,54 380,68 430,40 C470,22 495,30 520,16" fill="none" stroke="var(--f-ink)" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="520" cy="16" r="4" fill="var(--f-ink)"/>
      </svg>
      <div class="meta-row"><span><b>DM Mono</b> labels</span><span><b>Crimson Text</b> headings</span><span><b>DM Sans</b> body</span></div>
    </article>
    <article class="card span-4">
      <span class="label">Progress</span>
      <h3>Weekly goal</h3>
      <div class="stat-big" style="margin-top:8px">64%</div>
      <div class="progress"><i id="goalBar" style="width:64%"></i></div>
      <p style="margin-top:10px">Tap items below — state saves through <code class="note">await window.page.storage</code>.</p>
    </article>
    <article class="card span-7">
      <span class="label">Plan</span>
      <h3>Checklist</h3>
      <div class="checklist" id="checklist">
        <button class="check" data-k="one" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Adapt the hero to your subject</span></button>
        <button class="check" data-k="two" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Add the sections the user asked for</span></button>
        <button class="check" data-k="three" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Wire real data and interactions</span></button>
        <button class="check" data-k="four" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Keep Flowr type and palette everywhere</span></button>
      </div>
    </article>
    <article class="card span-5">
      <span class="label">Details</span>
      <h3>Key notes</h3>
      <ul class="list">
        <li><span class="t">01</span><span class="title">One idea per card, one accent per page.</span><span class="tag">Rule</span></li>
        <li><span class="t">02</span><span class="title">Numbers aligned right in DM Sans, labels in DM Mono.</span><span class="tag">Type</span></li>
        <li><span class="t">03</span><span class="title">Hairlines instead of heavy cards.</span><span class="tag">Layout</span></li>
      </ul>
    </article>
  </section>

  <section class="section" id="plan">
    <div class="section-head"><h2>Reference table</h2><span class="label">02 / Details</span></div>
    <div class="card">
      <table class="table">
        <thead><tr><th>Item</th><th>Owner</th><th class="num">Value</th></tr></thead>
        <tbody>
          <tr><td>First entry</td><td>You</td><td class="num">12</td></tr>
          <tr><td>Second entry</td><td>Team</td><td class="num">48</td></tr>
          <tr><td>Third entry</td><td>Next week</td><td class="num">7</td></tr>
        </tbody>
      </table>
    </div>
  </section>

  <blockquote class="quote"><p>“Clarity is not emptiness — it is every element earning its place.”</p><footer>Flowr page system</footer></blockquote>
  <footer class="footer"><span>Flowr · Interactive page</span><span>Replace the content and keep the system</span></footer>
</div>`

const FLOWR_STARTER_SCRIPT = `
var store = window.page && window.page.storage ? window.page.storage : null;
var checks = Array.prototype.slice.call(document.querySelectorAll('#checklist .check'));
function paint(){
  var done = checks.filter(function(b){ return b.getAttribute('aria-pressed') === 'true'; }).length;
  var pct = checks.length ? Math.round(done * 100 / checks.length) : 0;
  var p = document.getElementById('heroPct'); if (p) p.textContent = pct + '%';
  var bar = document.getElementById('goalBar'); if (bar) bar.style.width = pct + '%';
}
if (store) {
  store.list().then(function(all){ var s = all || {};
    checks.forEach(function(b){
      var k = b.getAttribute('data-k');
      b.setAttribute('aria-pressed', s[k] ? 'true' : 'false');
      b.addEventListener('click', function(){
        var next = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', next ? 'true' : 'false');
        var patch = {}; patch[k] = next;
        store.list().then(function(cur){ return store.set('flowr', Object.assign({}, cur || {}, patch)); }).catch(function(){});
        paint();
      });
    });
    paint();
  }).catch(paint);
} else { paint(); }
document.querySelectorAll('.cta-row .btn[data-prompt]').forEach(function(b){
  b.addEventListener('click', function(){ if (window.sendPrompt) window.sendPrompt(b.getAttribute('data-prompt')); });
});
`

export function flowrKitStarter(styleTag?: string): string {
  return flowrShell({ title: 'Flowr page', body: FLOWR_STARTER_BODY, script: FLOWR_STARTER_SCRIPT })
}

/* ───────────────────────── Presets (all Flowr design system) ───────────────────────── */

function dashboardPreset(): string {
  const body = `
<div class="page">
  <header class="masthead">
    <strong>Flowr</strong>
    <nav><a href="#figures">Figures</a><a href="#focus">Focus</a><a href="#up-next">Up next</a></nav>
    <span>Dashboard</span>
  </header>
  <section class="hero">
    <div>
      <h1 class="display">The week, <em>at a glance.</em></h1>
      <p class="deck">Your tasks, focus time and momentum on one calm page — ask the agent to connect real numbers from your vault.</p>
    </div>
    <aside class="hero-aside"><div class="big" id="ringPct">68%</div><p>of this week's focus goal reached</p></aside>
  </section>
  <section class="section" id="figures">
    <div class="section-head"><h2>Key figures</h2><div class="seg" id="range"><button data-range="week" aria-pressed="true">This week</button><button data-range="month" aria-pressed="false">Month</button></div></div>
    <div class="kpis">
      <div class="kpi"><span class="label">Open tasks</span><div class="val" data-k="tasks">12</div><span class="delta down">4 due today</span></div>
      <div class="kpi"><span class="label">Focus hours</span><div class="val" data-k="focus">18.5<small> h</small></div><span class="delta up">▲ +2.4 vs last week</span></div>
      <div class="kpi"><span class="label">Notes edited</span><div class="val" data-k="notes">27</div><span class="delta">5 new</span></div>
      <div class="kpi"><span class="label">Streak</span><div class="val" data-k="streak">9<small> days</small></div><span class="delta">best 14</span></div>
    </div>
  </section>
  <section class="section grid">
    <article class="card span-8">
      <span class="label">Activity</span>
      <h3>Weekly effort</h3>
      <div class="bars labels" id="bars" aria-label="Daily focus hours">
        <i style="height:46%"></i><i style="height:64%"></i><i style="height:52%"></i><i style="height:84%"></i><i style="height:70%"></i><i style="height:92%"></i><i style="height:38%"></i>
      </div>
      <div class="meta-row" style="margin-top:8px"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div>
    </article>
    <article class="card span-4">
      <span class="label">Goal</span>
      <h3>Monthly progress</h3>
      <div class="stat-big" style="margin-top:8px">68%</div>
      <div class="progress"><i style="width:68%"></i></div>
      <p style="margin-top:10px">Replace these figures with real vault data — the agent can wire notes and tasks.</p>
    </article>
    <article class="card span-7" id="up-next">
      <span class="label">Up next</span>
      <h3>Today's plan</h3>
      <ul class="list">
        <li><span class="t">09:00</span><span class="title">Review notes and pick three priorities</span><span class="tag">Focus</span></li>
        <li><span class="t">11:00</span><span class="title">Deep work block — no feeds</span><span class="tag">Focus</span></li>
        <li><span class="t">16:00</span><span class="title">Weekly review and calendar look-ahead</span><span class="tag">Admin</span></li>
      </ul>
    </article>
    <article class="card span-5" id="focus">
      <span class="label">Checklist</span>
      <h3>Done today</h3>
      <div class="checklist" id="checks">
        <button class="check" data-k="a" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Clear inbox to zero</span></button>
        <button class="check" data-k="b" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">One 50-minute focus block</span></button>
        <button class="check" data-k="c" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Write tomorrow's three tasks</span></button>
      </div>
    </article>
  </section>
  <footer class="footer"><span>Flowr · Dashboard</span><span>Saved in your vault</span></footer>
</div>`
  const script = `
var store = window.page && window.page.storage ? window.page.storage : null;
var checks = Array.prototype.slice.call(document.querySelectorAll('#checks .check'));
function paint(){
  var done = checks.filter(function(b){ return b.getAttribute('aria-pressed') === 'true'; }).length;
  var pct = Math.round((48 + done * 8));
  var r = document.getElementById('ringPct'); if (r) r.textContent = Math.min(100, pct) + '%';
}
if (store) { store.list().then(function(s){ s = s || {};
  checks.forEach(function(b){ b.setAttribute('aria-pressed', s[b.getAttribute('data-k')] ? 'true' : 'false');
    b.addEventListener('click', function(){ var n = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', n ? 'true' : 'false');
      var p = {}; p[b.getAttribute('data-k')] = n;
      store.list().then(function(cur){ return store.set('dash', Object.assign({}, cur || {}, p)); }).catch(function(){});
      paint(); });
  });
  paint();
}).catch(paint); } else { paint(); }
var ranges = { week: ['12','18.5','27','9'], month: ['41','76','98','22'] };
document.querySelectorAll('#range button').forEach(function(b){
  b.addEventListener('click', function(){
    document.querySelectorAll('#range button').forEach(function(x){ x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    var v = ranges[b.getAttribute('data-range')];
    document.querySelectorAll('.kpi .val').forEach(function(el, i){ el.textContent = v[i] || ''; });
  });
});
`
  return flowrShell({ title: 'Dashboard', template: 'dashboard', body, script })
}

function calendarPreset(): string {
  const days = [
    ['Mon', '21', ['Focus block 9:00–10:30', 'Walk without phone']],
    ['Tue', '22', ['Study — one chapter', 'Call someone you like']],
    ['Wed', '23', ['Deep work before noon', 'Gym · upper body', 'Cook at home']],
    ['Thu', '24', ['Review notes aloud', 'Plan the weekend']],
    ['Fri', '25', ['Ship one small thing', 'Evening offline']],
    ['Sat', '26', ['Long walk or a film', 'No feeds']],
    ['Sun', '27', ['Slow reset', 'Pick three wins']],
  ]
  const weekHtml = days
    .map(([dow, num, items], i) => `    <article class="day${i === 2 ? ' today' : ''}"><div class="dow"><span>${dow}</span><b>${num}</b></div><ul>${(items as string[]).map((it) => `<li>${it}</li>`).join('')}</ul><div class="foot">${i === 2 ? 'Today' : i < 2 ? 'Done' : 'Planned'}</div></article>`)
    .join('\n')
  const body = `
<div class="page">
  <header class="masthead">
    <strong>Flowr</strong>
    <nav><a href="#week">Week</a><a href="#agenda">Agenda</a><a href="#habits">Habits</a></nav>
    <span>Calendar</span>
  </header>
  <section class="hero">
    <div>
      <h1 class="display">A calm week, <em>on purpose.</em></h1>
      <p class="deck">Plan the week gently — a few honest priorities each day, one goal, and small habits you can actually keep.</p>
      <div class="meta-row"><span>Week <b>48</b></span><span>December <b>2026</b></span><span>Saved in <b>your vault</b></span></div>
    </div>
    <aside class="hero-aside"><div class="big" id="goalPct">0%</div><p>of this week's checklist ticked</p></aside>
  </section>
  <section class="section" id="week">
    <div class="section-head"><h2>Week view</h2><span class="label">21 – 27 December</span></div>
    <div class="week">
${weekHtml}
    </div>
  </section>
  <section class="section grid">
    <article class="card span-7" id="agenda">
      <span class="label">Checklist</span>
      <h3>This week's plan</h3>
      <div class="checklist" id="weekChecks">
        <button class="check" data-k="w1" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Pick three priorities for the week</span></button>
        <button class="check" data-k="w2" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Block two deep-work mornings</span></button>
        <button class="check" data-k="w3" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">One phone-free evening</span></button>
        <button class="check" data-k="w4" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Sunday reset — 20 minutes</span></button>
      </div>
    </article>
    <article class="card span-5" id="habits">
      <span class="label">Focus note</span>
      <h3>One thing that matters</h3>
      <textarea class="input" id="goalNote" style="height:92px;width:100%;padding:10px 12px;resize:vertical;margin-top:8px" placeholder="Write it in a single sentence…"></textarea>
      <div class="meta-row" style="margin-top:10px"><span><b>Autosaved</b> as you type</span></div>
    </article>
  </section>
  <section class="section grid">
    <article class="card span-6">
      <span class="label">Rule</span>
      <h3>Keep mornings empty</h3>
      <p>They fill themselves. Protect the first hour for the work that matters, not for other people's urgency.</p>
    </article>
    <article class="card span-6">
      <span class="label">Rule</span>
      <h3>Finish before choosing</h3>
      <p>Finish the chapter, the page or the call before picking the next one — open loops drain focus.</p>
    </article>
  </section>
  <footer class="footer"><span>Flowr · Calendar</span><span>Tap to tick — saved automatically</span></footer>
</div>`
  const script = `
var store = window.page && window.page.storage ? window.page.storage : null;
var checks = Array.prototype.slice.call(document.querySelectorAll('#weekChecks .check'));
function paint(){
  var done = checks.filter(function(b){ return b.getAttribute('aria-pressed') === 'true'; }).length;
  var pct = checks.length ? Math.round(done * 100 / checks.length) : 0;
  var el = document.getElementById('goalPct'); if (el) el.textContent = pct + '%';
}
if (store) {
  store.list().then(function(s){ s = s || {};
    checks.forEach(function(b){ b.setAttribute('aria-pressed', s[b.getAttribute('data-k')] ? 'true' : 'false');
      b.addEventListener('click', function(){ var n = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', n ? 'true' : 'false');
        var p = {}; p[b.getAttribute('data-k')] = n;
        store.list().then(function(cur){ return store.set('cal', Object.assign({}, cur || {}, p)); }).catch(function(){});
        paint(); });
    });
    paint();
  }).catch(paint);
  var note = document.getElementById('goalNote');
  if (note) {
    store.get('goalNote').then(function(v){ if (typeof v === 'string') note.value = v; }).catch(function(){});
    note.addEventListener('input', function(){ store.set('goalNote', note.value).catch(function(){}); });
  }
} else { paint(); }
`
  return flowrShell({ title: 'Calendar', template: 'calendar', body, script })
}

function landingPreset(): string {
  const body = `
<div class="page">
  <header class="masthead">
    <strong>Flowr</strong>
    <nav><a href="#features">Features</a><a href="#note">Note</a><a href="#join">Join</a></nav>
    <span>Landing page</span>
  </header>
  <section class="hero">
    <div>
      <h1 class="display">A calmer place for <em>your thinking.</em></h1>
      <p class="deck">Notes, boards and pages that stay on your machine — private by default, designed to be read slowly and kept for years.</p>
      <div class="cta-row">
        <button class="btn primary" data-prompt="Tell me more about the waitlist for Flowr">Join the waitlist</button>
        <a class="btn" href="#features">See how it works</a>
      </div>
      <div class="meta-row"><span>Local-first</span><span>Plain files</span><span>No subscription required</span></div>
    </div>
    <aside class="hero-aside"><div class="big">02</div><p>minutes to set up — your vault is just a folder you own.</p></aside>
  </section>
  <section class="section" id="features">
    <div class="section-head"><h2>Why it feels different</h2><span class="label">Three quiet promises</span></div>
    <div class="grid">
      <article class="card span-4"><span class="label">01 / Private</span><h3>Everything stays yours</h3><p>Your notes and pages are plain files on your disk. No cloud account required to open them.</p></article>
      <article class="card span-4"><span class="label">02 / Composed</span><h3>Reading first</h3><p>Crimson Text headings, DM Sans body text and generous margins — content stays in front.</p></article>
      <article class="card span-4"><span class="label">03 / Useful</span><h3>Tools when you need them</h3><p>Trackers, planners and study pages that actually save their state, styled like the rest of the app.</p></article>
    </div>
  </section>
  <section class="section grid" id="note">
    <article class="card span-7">
      <span class="label">A note from the maker</span>
      <h3>Software should feel like a desk, not a feed.</h3>
      <p>We built Flowr because writing things down deserves better than infinite scroll. Every page is a small room with a door you can close — calm colours, steady type, nothing pulling for attention.</p>
      <div class="meta-row" style="margin-top:12px"><span><b>Local</b> vault</span><span><b>Yours</b> to export</span></div>
    </article>
    <article class="card span-5" id="join">
      <span class="label">Waitlist</span>
      <h3>Get early access</h3>
      <p>Leave your email — it stays on this page's local storage until you submit.</p>
      <form class="form-row" id="joinForm">
        <input class="input" id="email" type="email" placeholder="you@example.com" aria-label="Email address" required>
        <button class="btn primary" type="submit">Join</button>
      </form>
      <p class="note" id="joinMsg" aria-live="polite" style="margin-top:8px">No spam. One note when a spot opens.</p>
    </article>
  </section>
  <section class="section">
    <blockquote class="quote"><p>“Clarity is not emptiness — it is every element earning its place.”</p><footer>Flowr design principle</footer></blockquote>
  </section>
  <footer class="footer"><span>Flowr · Landing page</span><span>Replace the copy and product name</span></footer>
</div>`
  const script = `
var store = window.page && window.page.storage ? window.page.storage : null;
var form = document.getElementById('joinForm');
var email = document.getElementById('email');
var msg = document.getElementById('joinMsg');
if (store && email) {
  store.get('email').then(function(v){ if (typeof v === 'string') email.value = v; }).catch(function(){});
  email.addEventListener('input', function(){ store.set('email', email.value).catch(function(){}); });
}
if (form) {
  form.addEventListener('submit', function(e){
    e.preventDefault();
    if (!email || !email.value.trim()) return;
    if (msg) msg.textContent = 'You are on the list — we will write when a spot opens.';
    if (store) store.set('email', email.value).catch(function(){});
  });
}
`
  return flowrShell({ title: 'Landing Page', template: 'landing', body, script })
}

function studyPreset(): string {
  const body = `
<div class="page">
  <header class="masthead">
    <strong>Flowr</strong>
    <nav><a href="#idea">Core idea</a><a href="#terms">Key terms</a><a href="#plan">Plan</a></nav>
    <span>Study page</span>
  </header>
  <section class="hero">
    <div>
      <h1 class="display">Learn it once, <em>understand it twice.</em></h1>
      <p class="deck">Read top to bottom, tick what you finish, then teach it back in your own words. Ask the agent to add sources, examples or exercises.</p>
      <div class="meta-row"><span>Reading time <b>5 min</b></span><span>Checklist <b>saved</b></span><span>Quiz <b>3 questions</b></span></div>
    </div>
    <aside class="hero-aside"><div class="big" id="studyPct">0%</div><p>of today's study plan done</p></aside>
  </section>
  <section class="section" id="idea">
    <div class="section-head"><h2>Core idea</h2><span class="label">01 / Orientation</span></div>
    <article class="card">
      <p style="font-size:15px;line-height:1.65;color:var(--f-ink)">Write the one-paragraph idea this page is about. Keep it short and concrete — the rest of the page explains it, tests it and gives you a way to practise it.</p>
      <p style="margin-top:10px">A good study page moves from <strong>orientation</strong> (what is this?) to <strong>retrieval</strong> (can I say it without looking?) to <strong>practice</strong> (can I use it?). Each section below plays one of those roles.</p>
    </article>
  </section>
  <section class="section" id="terms">
    <div class="section-head"><h2>Key terms</h2><span class="label">02 / Retrieval</span></div>
    <div class="grid">
      <article class="card span-6">
        <ul class="list">
          <li><span class="t">01</span><span class="title">First term — one-line definition in your own words.</span></li>
          <li><span class="t">02</span><span class="title">Second term — where it shows up in practice.</span></li>
          <li><span class="t">03</span><span class="title">Third term — the common mistake people make.</span></li>
        </ul>
      </article>
      <article class="card span-6">
        <span class="label">Worked example</span>
        <h3>Walk through it slowly</h3>
        <p>Replace this block with a concrete example, a diagram or a short derivation — then explain the key step in one sentence.</p>
        <div class="meta-row" style="margin-top:10px"><span><b>Ask:</b> “add a worked example”</span></div>
      </article>
    </div>
  </section>
  <section class="section" id="plan">
    <div class="section-head"><h2>Today's plan</h2><span class="label">03 / Practice</span></div>
    <div class="grid">
      <article class="card span-7">
        <div class="checklist" id="studyChecks">
          <button class="check" data-k="s1" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Read the core idea once</span></button>
          <button class="check" data-k="s2" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Write key terms from memory</span></button>
          <button class="check" data-k="s3" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Do three practice questions</span></button>
          <button class="check" data-k="s4" aria-pressed="false"><span class="box">${CHECK_SVG}</span><span class="txt">Review mistakes and close the loop</span></button>
        </div>
      </article>
      <article class="card span-5">
        <span class="label">Quick check</span>
        <h3 id="quizQ">Which pass builds long-term memory best?</h3>
        <div class="chips" id="quiz" style="margin-top:10px">
          <button class="chip" data-ok="0">Highlighting the book</button>
          <button class="chip" data-ok="1">Retrieval without looking</button>
          <button class="chip" data-ok="0">Reading twice fast</button>
        </div>
        <p class="note" id="quizMsg" aria-live="polite" style="margin-top:10px"></p>
      </article>
    </div>
  </section>
  <section class="section">
    <blockquote class="quote"><p>“Understanding feels like familiarity, but it is built by retrieval — the effort of pulling the idea back out.”</p><footer>Study note</footer></blockquote>
  </section>
  <footer class="footer"><span>Flowr · Study page</span><span>Ticks persist between visits</span></footer>
</div>`
  const script = `
var store = window.page && window.page.storage ? window.page.storage : null;
var checks = Array.prototype.slice.call(document.querySelectorAll('#studyChecks .check'));
function paint(){
  var done = checks.filter(function(b){ return b.getAttribute('aria-pressed') === 'true'; }).length;
  var pct = checks.length ? Math.round(done * 100 / checks.length) : 0;
  var el = document.getElementById('studyPct'); if (el) el.textContent = pct + '%';
}
if (store) { store.list().then(function(s){ s = s || {};
  checks.forEach(function(b){ b.setAttribute('aria-pressed', s[b.getAttribute('data-k')] ? 'true' : 'false');
    b.addEventListener('click', function(){ var n = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', n ? 'true' : 'false');
      var p = {}; p[b.getAttribute('data-k')] = n;
      store.list().then(function(cur){ return store.set('study', Object.assign({}, cur || {}, p)); }).catch(function(){});
      paint(); });
  });
  paint();
}).catch(paint); } else { paint(); }
document.querySelectorAll('#quiz .chip').forEach(function(b){
  b.addEventListener('click', function(){
    document.querySelectorAll('#quiz .chip').forEach(function(x){ x.classList.remove('active'); });
    b.classList.add('active');
    var msg = document.getElementById('quizMsg'); if (!msg) return;
    msg.textContent = b.getAttribute('data-ok') === '1' ? 'Exactly — pulling the idea out builds memory.' : 'Not quite — try again: effort beats re-reading.';
  });
});
`
  return flowrShell({ title: 'Study Page', template: 'study', body, script })
}

/** Map preset id → Flowr-styled HTML document (id matches PagePreset ids). */
export function flowrPresetHtml(id: 'dashboard' | 'calendar' | 'landing' | 'study'): string {
  if (id === 'dashboard') return dashboardPreset()
  if (id === 'calendar') return calendarPreset()
  if (id === 'landing') return landingPreset()
  return studyPreset()
}
