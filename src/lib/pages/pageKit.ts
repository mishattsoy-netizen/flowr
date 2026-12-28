/**
 * Flowr Page Kit — art-directed starter systems for Interactive Pages.
 *
 * The old default (tokens-only flat cards) produced generic, boring pages. Each kit is a complete,
 * theme-aware mini design system: palette (light + dark), display typography, atmosphere/background,
 * signature layout, and interactive patterns backed by window.page.storage (with await!).
 * The agent calls `page_kit({style})` before create_page / a full page rewrite and adapts the starter.
 *
 * Rules baked into every kit:
 * - Light and dark via :root / :root[data-theme="dark"]; readable text, contrast ≥ 4.5:1.
 * - Uses local fonts injected by Flowr tokens: 'Crimson Text' (display, Flowr v7 palette), 'DM Sans', 'DM Mono'.
 * - No external network, no fixed positioning, no nested scroll regions, responsive at 900/640/380.
 * - Scripts use addEventListener / textContent (never innerHTML), await page.storage, reduced motion guard.
 */

import { flowrKitStarter } from './flowrKit'

export interface PageKit {
  id: string
  name: string
  vibe: string
  bestFor: string[]
  signature: string[]
  avoid: string
  starter: string
}

function doc(style: string, title: string, css: string, body: string, script: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="flowr-style" content="${style}">
<title>${title}</title>
<style>
${css}
</style>
</head>
<body>
${body}
<script>
(function () {
${script}
})();
</script>
</body>
</html>`
}

/* ───────────────────────── 1. AURORA — liquid glass / gradient mesh ───────────────────────── */
const AURORA = doc(
  'aurora',
  'Aurora page',
  `
:root {
  --bg: #f3f0ff; --bg-2: #e9e4ff; --ink: #15122b; --muted: #5b5672;
  --glass: rgba(255, 255, 255, 0.62); --glass-strong: rgba(255, 255, 255, 0.82);
  --line: rgba(21, 18, 43, 0.1); --chip: rgba(21, 18, 43, 0.06);
  --a1: #6d5cff; --a2: #ff6b9d; --a3: #35d0ba; --on-accent: #ffffff;
  --display: 'DM Sans', system-ui, sans-serif; --serif: 'Crimson Text', Georgia, serif; --mono: 'DM Mono', ui-monospace, monospace;
  --radius: 26px; --shadow: 0 24px 60px -28px rgba(51, 35, 120, 0.45);
}
:root[data-theme="dark"] {
  --bg: #0c0a1d; --bg-2: #141035; --ink: #f4f2ff; --muted: #a8a3c7;
  --glass: rgba(255, 255, 255, 0.06); --glass-strong: rgba(255, 255, 255, 0.1);
  --line: rgba(255, 255, 255, 0.12); --chip: rgba(255, 255, 255, 0.08);
  --a1: #8f81ff; --a2: #ff7fb0; --a3: #4fe3cc; --on-accent: #0c0a1d;
  --shadow: 0 30px 70px -30px rgba(0, 0, 0, 0.75);
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: var(--display); color: var(--ink); line-height: 1.55; min-height: 100vh;
  background:
    radial-gradient(60% 50% at 12% 8%, color-mix(in srgb, var(--a1) 34%, transparent), transparent 70%),
    radial-gradient(50% 45% at 88% 12%, color-mix(in srgb, var(--a2) 30%, transparent), transparent 70%),
    radial-gradient(55% 55% at 75% 92%, color-mix(in srgb, var(--a3) 26%, transparent), transparent 70%),
    linear-gradient(160deg, var(--bg), var(--bg-2));
  background-attachment: fixed;
}
.wrap { max-width: 1140px; margin: 0 auto; padding: 28px 28px 64px; }
.nav { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 10px 12px 10px 20px; border: 1px solid var(--line); background: var(--glass); backdrop-filter: blur(18px); border-radius: 999px; box-shadow: var(--shadow); position: sticky; top: 16px; z-index: 10; }
.brand { display: flex; align-items: center; gap: 9px; font-weight: 600; letter-spacing: -0.02em; }
.orb-dot { width: 22px; height: 22px; border-radius: 50%; background: conic-gradient(from 200deg, var(--a1), var(--a2), var(--a3), var(--a1)); box-shadow: 0 0 18px color-mix(in srgb, var(--a1) 60%, transparent); }
.nav-links { display: flex; gap: 4px; flex-wrap: wrap; }
.nav-links a { color: var(--muted); text-decoration: none; font-size: 13px; padding: 7px 12px; border-radius: 999px; }
.nav-links a:hover { color: var(--ink); background: var(--chip); }
.cta { border: 0; border-radius: 999px; padding: 9px 16px; font: inherit; font-size: 13px; font-weight: 600; color: #fff; background: linear-gradient(120deg, var(--a1), var(--a2)); cursor: pointer; box-shadow: 0 10px 24px -10px color-mix(in srgb, var(--a1) 70%, transparent); }
.hero { display: grid; grid-template-columns: 1.25fr 0.75fr; gap: 28px; align-items: end; padding: 64px 4px 34px; }
.eyebrow { display: inline-flex; align-items: center; gap: 8px; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); background: var(--chip); border: 1px solid var(--line); padding: 5px 11px; border-radius: 999px; }
h1 { font-family: var(--serif); font-weight: 400; font-size: clamp(44px, 7vw, 86px); line-height: 0.96; letter-spacing: -0.035em; margin: 18px 0 16px; }
h1 em { font-style: italic; background: linear-gradient(100deg, var(--a1), var(--a2) 55%, var(--a3)); -webkit-background-clip: text; background-clip: text; color: transparent; }
.deck { color: var(--muted); font-size: 17px; max-width: 46ch; margin: 0; }
.hero-side { display: flex; flex-direction: column; gap: 12px; }
.stat-card { border: 1px solid var(--line); background: var(--glass); backdrop-filter: blur(18px); border-radius: var(--radius); padding: 20px 22px; box-shadow: var(--shadow); }
.stat-label { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); }
.stat-num { font-size: 46px; font-weight: 600; letter-spacing: -0.04em; line-height: 1; margin-top: 6px; font-variant-numeric: tabular-nums; }
.stat-delta { display: inline-flex; align-items: center; gap: 5px; margin-top: 8px; font-size: 12px; color: var(--a3); }
.section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin: 38px 4px 14px; }
.section-head h2 { font-family: var(--serif); font-weight: 400; font-size: 28px; letter-spacing: -0.02em; margin: 0; }
.section-head span { color: var(--muted); font-size: 12px; }
.bento { display: grid; grid-template-columns: repeat(12, 1fr); gap: 14px; }
.tile { border: 1px solid var(--line); background: var(--glass); backdrop-filter: blur(18px); border-radius: var(--radius); padding: 20px 22px; box-shadow: var(--shadow); transition: transform 180ms ease, background 180ms ease; }
.tile:hover { transform: translateY(-2px); background: var(--glass-strong); }
.tile.span-8 { grid-column: span 8; } .tile.span-4 { grid-column: span 4; } .tile.span-6 { grid-column: span 6; } .tile.span-12 { grid-column: span 12; }
.tile h3 { margin: 0 0 8px; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
.tile p { margin: 0; color: var(--muted); font-size: 13.5px; }
.ring-row { display: flex; align-items: center; gap: 18px; margin-top: 6px; }
.ring-wrap { position: relative; width: 112px; height: 112px; flex: none; }
.ring-wrap svg { transform: rotate(-90deg); }
.ring-val { position: absolute; inset: 0; display: grid; place-items: center; font-size: 24px; font-weight: 600; letter-spacing: -0.03em; }
.bars { display: flex; align-items: flex-end; gap: 7px; height: 96px; margin-top: 14px; }
.bars i { flex: 1; border-radius: 8px 8px 4px 4px; background: linear-gradient(180deg, var(--a1), color-mix(in srgb, var(--a2) 70%, transparent)); min-height: 8px; opacity: 0.9; }
.checklist { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.check { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 14px; background: var(--chip); cursor: pointer; font-size: 13.5px; text-align: left; color: var(--ink); }
.check[aria-pressed="true"] { color: var(--muted); text-decoration: line-through; background: transparent; }
.check .box { width: 18px; height: 18px; border-radius: 6px; border: 1.5px solid var(--line); display: grid; place-items: center; flex: none; color: var(--on-accent); }
.check[aria-pressed="true"] .box { background: linear-gradient(135deg, var(--a1), var(--a3)); border-color: transparent; }
.check .box svg { width: 12px; height: 12px; opacity: 0; }
.check[aria-pressed="true"] .box svg { opacity: 1; }
.footer { margin-top: 46px; padding-top: 16px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; gap: 12px; color: var(--muted); font-size: 12px; }
@media (max-width: 900px) {
  .hero { grid-template-columns: 1fr; padding-top: 40px; }
  .tile.span-8, .tile.span-4, .tile.span-6 { grid-column: span 12; }
  .nav-links { display: none; }
}
@media (max-width: 640px) { .wrap { padding: 16px 14px 44px; } h1 { font-size: 46px; } .nav { top: 8px; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`,
  `
<div class="wrap">
  <nav class="nav">
    <div class="brand"><span class="orb-dot"></span> Aurora</div>
    <div class="nav-links"><a href="#overview">Overview</a><a href="#signals">Signals</a><a href="#focus">Focus</a></div>
    <button class="cta" data-action="ask">Plan with AI</button>
  </nav>

  <header class="hero">
    <div>
      <span class="eyebrow">Live workspace · updated today</span>
      <h1>Make complexity <em>feel calm.</em></h1>
      <p class="deck">One soft-glowing surface for your metrics, milestones and daily focus — clear at a glance, quiet by default.</p>
    </div>
    <div class="hero-side">
      <div class="stat-card">
        <div class="stat-label">Weekly momentum</div>
        <div class="stat-num">82<span style="font-size:22px;color:var(--muted)">%</span></div>
        <div class="stat-delta">▲ 12% vs last week</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Focus time</div>
        <div class="stat-num">4h 20m</div>
        <div class="stat-delta" style="color:var(--a2)">● 5-day streak</div>
      </div>
    </div>
  </header>

  <div class="section-head" id="overview"><h2>Overview</h2><span>Tap tiles to explore</span></div>
  <section class="bento">
    <article class="tile span-8">
      <h3>Weekly rhythm</h3>
      <p>Progress across the last 7 days — the taller the bar, the deeper the session.</p>
      <div class="bars" aria-label="Daily progress bars">
        <i style="height:38%"></i><i style="height:56%"></i><i style="height:44%"></i><i style="height:78%"></i><i style="height:62%"></i><i style="height:90%"></i><i style="height:48%"></i>
      </div>
    </article>
    <article class="tile span-4">
      <h3>Completion</h3>
      <div class="ring-row">
        <div class="ring-wrap">
          <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true">
            <circle cx="56" cy="56" r="46" fill="none" stroke="var(--line)" stroke-width="10"/>
            <circle id="ring" cx="56" cy="56" r="46" fill="none" stroke="var(--a1)" stroke-width="10" stroke-linecap="round" stroke-dasharray="289" stroke-dashoffset="105"/>
          </svg>
          <div class="ring-val" id="ringVal">64%</div>
        </div>
        <p>4 of 6 milestones shipped this week. Keep the calm pace.</p>
      </div>
    </article>
    <article class="tile span-6" id="signals">
      <h3>Signals</h3>
      <p>Every tile reacts to your state saved via window.page.storage — reload keeps your ticks.</p>
    </article>
    <article class="tile span-6" id="focus">
      <h3>Today's focus</h3>
      <div class="checklist" id="checks">
        <button class="check" data-key="a" aria-pressed="false"><span class="box"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 6.5l2.5 2.5L10 3"/></svg></span> Deep work block — 50 minutes</button>
        <button class="check" data-key="b" aria-pressed="false"><span class="box"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 6.5l2.5 2.5L10 3"/></svg></span> Review yesterday's notes</button>
        <button class="check" data-key="c" aria-pressed="false"><span class="box"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 6.5l2.5 2.5L10 3"/></svg></span> One small milestone closed</button>
      </div>
    </article>
  </section>

  <footer class="footer"><span>Aurora · designed in Flowr</span><span>Adapt every section to your content</span></footer>
</div>
`,
  `
var store = window.page && window.page.storage ? window.page.storage : null;
if (store) { try {
  Promise.all([store.list()]).then(function (all) {
    var state = (all && all[0]) || {};
    document.querySelectorAll('.check').forEach(function (b) {
      var k = 'aurora_' + b.getAttribute('data-key');
      b.setAttribute('aria-pressed', state[k] ? 'true' : 'false');
      b.addEventListener('click', function () {
        var next = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', next ? 'true' : 'false');
        var patch = {}; patch[k] = next;
        store.list().then(function (cur) { var merged = Object.assign({}, cur || {}, patch); return store.set('state', merged); }).catch(function () {});
      });
    });
  }).catch(function () {});
} catch (e) {} }
document.querySelectorAll('[data-action="ask"]').forEach(function (btn) {
  btn.addEventListener('click', function () { if (window.sendPrompt) window.sendPrompt('Help me plan my next focus block'); });
});
`,
)

/* ───────────────────────── 2. EDITORIAL — magazine / study / reading ───────────────────────── */
const EDITORIAL = doc(
  'editorial',
  'Editorial page',
  `
:root {
  --paper: #f6f1e7; --paper-2: #efe7d8; --ink: #1c1915; --muted: #6d6457; --faint: #a29784;
  --rule: rgba(28, 25, 21, 0.16); --accent: #c84b24; --accent-soft: rgba(200, 75, 36, 0.1); --mark: #f3d57a;
  --serif: 'Crimson Text', Georgia, 'Times New Roman', serif; --sans: 'DM Sans', system-ui, sans-serif; --mono: 'DM Mono', ui-monospace, monospace;
}
:root[data-theme="dark"] {
  --paper: #141210; --paper-2: #1c1917; --ink: #f0e9dc; --muted: #a89d8c; --faint: #756c5f;
  --rule: rgba(240, 233, 220, 0.16); --accent: #ff7a4d; --accent-soft: rgba(255, 122, 77, 0.12); --mark: rgba(243, 213, 122, 0.24);
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: var(--sans); color: var(--ink); line-height: 1.58; background: var(--paper);
  background-image: radial-gradient(rgba(120, 100, 70, 0.07) 1px, transparent 1px); background-size: 5px 5px;
}
.wrap { max-width: 1080px; margin: 0 auto; padding: 26px 30px 72px; }
.masthead { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding-bottom: 12px; border-bottom: 2px solid var(--ink); font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; }
.masthead strong { font-family: var(--serif); font-size: 19px; letter-spacing: 0.08em; font-weight: 600; }
.masthead span { color: var(--muted); }
.hero { display: grid; grid-template-columns: 1fr 240px; gap: 34px; padding: 44px 0 26px; border-bottom: 1px solid var(--rule); }
.kicker { font-size: 11px; letter-spacing: 0.18em; text-transform: uppercase; color: var(--accent); margin-bottom: 12px; }
h1 { font-family: var(--serif); font-weight: 400; font-size: clamp(42px, 6.4vw, 82px); line-height: 0.98; letter-spacing: -0.02em; margin: 0 0 16px; }
h1 em { font-style: italic; color: var(--accent); }
.deck { font-family: var(--serif); font-size: clamp(18px, 2vw, 22px); line-height: 1.42; color: var(--muted); max-width: 56ch; margin: 0; }
.byline { font-size: 12px; color: var(--muted); display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; }
.byline b { color: var(--ink); font-weight: 600; }
.hero-note { border-left: 2px solid var(--accent); padding-left: 16px; align-self: end; }
.hero-note .big { font-family: var(--serif); font-size: 42px; line-height: 1; letter-spacing: -0.02em; }
.hero-note p { margin: 8px 0 0; font-size: 12.5px; color: var(--muted); }
.article { display: grid; grid-template-columns: 64px minmax(0, 1fr) 250px; gap: 30px; padding-top: 30px; }
.chapter-num { font-family: var(--serif); font-size: 40px; line-height: 1; color: var(--faint); font-variant-numeric: tabular-nums; }
.col-main { max-width: 66ch; }
.col-main h2 { font-family: var(--serif); font-weight: 400; font-size: 32px; line-height: 1.08; letter-spacing: -0.015em; margin: 0 0 10px; }
.col-main h2 .mark { background: linear-gradient(transparent 58%, var(--mark) 58%); padding: 0 2px; }
.col-main p { font-size: 15.5px; margin: 0 0 14px; color: var(--ink); }
.col-main p.lead::first-letter { font-family: var(--serif); font-size: 58px; float: left; line-height: 0.82; padding: 6px 10px 0 0; color: var(--accent); }
.pull { font-family: var(--serif); font-size: 26px; line-height: 1.22; font-style: italic; padding: 20px 0; margin: 20px 0; border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule); color: var(--ink); }
.steps { list-style: none; padding: 0; margin: 18px 0; counter-reset: step; display: flex; flex-direction: column; gap: 10px; }
.steps li { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; background: var(--paper-2); border-radius: 10px; font-size: 14px; }
.steps li::before { counter-increment: step; content: counter(step); font-family: var(--mono); font-size: 11px; padding: 3px 7px; border-radius: 6px; background: var(--ink); color: var(--paper); }
.margin { display: flex; flex-direction: column; gap: 16px; }
.stat-block { border-top: 1px solid var(--ink); padding-top: 10px; }
.stat-block .num { font-family: var(--serif); font-size: 40px; line-height: 1; letter-spacing: -0.02em; }
.stat-block .lbl { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); margin-top: 4px; }
.check-card { background: var(--paper-2); border: 1px solid var(--rule); border-radius: 14px; padding: 14px; }
.check-card h3 { font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em; color: var(--muted); margin: 0 0 10px; font-weight: 600; }
.check-card label { display: flex; align-items: flex-start; gap: 9px; padding: 6px 0; font-size: 13.5px; cursor: pointer; }
.check-card input { accent-color: var(--accent); width: 15px; height: 15px; margin-top: 2px; }
.check-card input:checked + span { color: var(--muted); text-decoration: line-through; }
.progress-line { height: 3px; background: var(--rule); margin-top: 12px; border-radius: 9px; overflow: hidden; }
.progress-line i { display: block; height: 100%; width: 0%; background: var(--accent); transition: width 240ms ease; }
.footer { margin-top: 44px; padding-top: 14px; border-top: 2px solid var(--ink); display: flex; justify-content: space-between; color: var(--muted); font-size: 12px; }
@media (max-width: 900px) {
  .hero { grid-template-columns: 1fr; }
  .article { grid-template-columns: 44px minmax(0, 1fr); }
  .margin { grid-column: 1 / -1; flex-direction: row; flex-wrap: wrap; }
  .margin > * { flex: 1 1 220px; }
}
@media (max-width: 640px) { .wrap { padding: 18px 16px 48px; } .article { grid-template-columns: 1fr; } .chapter-num { font-size: 26px; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`,
  `
<div class="wrap">
  <header class="masthead">
    <strong>Field Notes</strong>
    <span>Issue 01 · Reading time 6 min</span>
    <span>Your personal desk</span>
  </header>

  <section class="hero">
    <div>
      <div class="kicker">The Quiet Edge</div>
      <h1>Learn slowly, <em>remember deeply.</em></h1>
      <p class="deck">A compact editorial page for study notes, reading summaries and long-form thinking — generous type, numbered chapters, and one checklist that actually sticks.</p>
      <div class="byline"><span>By <b>Your Name</b></span><span>·</span><span>Updated today</span><span>·</span><span>Editorial kit</span></div>
    </div>
    <aside class="hero-note">
      <div class="big">03</div>
      <p>chapters in this issue — each one ends with a single takeaway you can recall without notes.</p>
    </aside>
  </section>

  <section class="article">
    <div class="chapter-num">01</div>
    <div class="col-main">
      <h2>The <span class="mark">three-pass</span> method</h2>
      <p class="lead">The first pass is orientation: skim the headings, look at diagrams, write three questions in the margin. You are mapping territory before walking it.</p>
      <p>On the second pass, explain each idea aloud in one sentence — without looking. If a sentence stalls, you have found the exact gap worth studying. The third pass compresses everything into a one-page recall sheet.</p>
      <blockquote class="pull">“Understanding feels like familiarity, but it is built by retrieval — the effort of pulling the idea back out.”</blockquote>
      <h2 style="margin-top:26px">Three moves for this week</h2>
      <ol class="steps">
        <li><div><strong>Close the book.</strong> Write what you remember in 90 seconds; only then check.</div></li>
        <li><div><strong>Teach the wall.</strong> Say it out loud as if a friend is listening.</div></li>
        <li><div><strong>Space it.</strong> Revisit tomorrow, then in three days.</div></li>
      </ol>
      <p>Each chapter is intentionally short. The margin on the right holds your progress and the checklist you can tick — saved between visits.</p>
    </div>
    <aside class="margin">
      <div class="stat-block"><div class="num" id="pct">0%</div><div class="lbl">Recall checklist</div></div>
      <div class="check-card">
        <h3>Today's plan</h3>
        <label><input type="checkbox" data-k="one"><span>Skim + write 3 questions</span></label>
        <label><input type="checkbox" data-k="two"><span>Explain two sections aloud</span></label>
        <label><input type="checkbox" data-k="three"><span>One-page recall sheet</span></label>
        <label><input type="checkbox" data-k="four"><span>Schedule the 3-day review</span></label>
        <div class="progress-line"><i id="bar"></i></div>
      </div>
      <div class="stat-block"><div class="num">4×</div><div class="lbl">Weekly sessions</div></div>
    </aside>
  </section>

  <footer class="footer"><span>Field Notes — editorial kit</span><span>Set your own title, chapters and content</span></footer>
</div>
`,
  `
var store = window.page && window.page.storage ? window.page.storage : null;
var boxes = Array.prototype.slice.call(document.querySelectorAll('input[data-k]'));
function paint() {
  var done = boxes.filter(function (b) { return b.checked; }).length;
  var pct = boxes.length ? Math.round(done * 100 / boxes.length) : 0;
  document.getElementById('pct').textContent = pct + '%';
  document.getElementById('bar').style.width = pct + '%';
}
if (store) {
  store.list().then(function (all) {
    var s = all || {};
    boxes.forEach(function (b) { b.checked = !!s[b.getAttribute('data-k')]; });
    paint();
    boxes.forEach(function (b) {
      b.addEventListener('change', function () {
        var patch = {}; patch[b.getAttribute('data-k')] = b.checked;
        store.list().then(function (cur) { return store.set('ed', Object.assign({}, cur || {}, patch)); }).catch(function () {});
        paint();
      });
    });
  }).catch(paint);
} else { paint(); }
`,
)

/* ───────────────────────── 3. BRUTAL — neo-brutalist pop ───────────────────────── */
const BRUTAL = doc(
  'brutal',
  'Brutal page',
  `
:root {
  --bg: #f4f1e8; --ink: #0d0d0d; --paper: #fffdf6; --yellow: #ffe14d; --blue: #4057ff; --coral: #ff5a36; --mint: #7de2b8;
  --border: 2.5px solid var(--ink); --shadow: 7px 7px 0 var(--ink); --sans: 'DM Sans', system-ui, sans-serif; --serif: 'Crimson Text', Georgia, serif; --mono: 'DM Mono', ui-monospace, monospace;
}
:root[data-theme="dark"] {
  --bg: #121212; --ink: #f6f1e4; --paper: #1b1b1b; --yellow: #ffe14d; --blue: #6a7bff; --coral: #ff6b47; --mint: #7de2b8;
  --shadow: 7px 7px 0 rgba(246, 241, 228, 0.9);
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: var(--sans); color: var(--ink); background: var(--bg); line-height: 1.5; }
.wrap { max-width: 1140px; margin: 0 auto; padding: 20px 22px 60px; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 0 18px; border-bottom: var(--border); }
.logo { font-weight: 800; font-size: 22px; letter-spacing: -0.04em; display: flex; align-items: center; gap: 8px; }
.logo i { width: 18px; height: 18px; background: var(--coral); border: var(--border); display: inline-block; transform: rotate(8deg); }
.nav { display: flex; gap: 8px; align-items: center; }
.nav a { color: var(--ink); text-decoration: none; font-size: 13px; font-weight: 600; padding: 6px 10px; border-radius: 999px; }
.nav a:hover { background: var(--yellow); border: 2px solid var(--ink); padding: 4px 8px; }
.pill-btn { font-family: var(--sans); font-weight: 700; font-size: 13px; padding: 9px 16px; border: var(--border); background: var(--yellow); color: #0d0d0d; cursor: pointer; box-shadow: 4px 4px 0 var(--ink); border-radius: 10px; transition: transform 120ms ease, box-shadow 120ms ease; }
.pill-btn:hover { transform: translate(-2px, -2px); box-shadow: 6px 6px 0 var(--ink); }
.pill-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 var(--ink); }
.marquee { overflow: hidden; border-bottom: var(--border); background: var(--blue); color: #fff; font-family: var(--mono); font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap; padding: 8px 0; margin: 0 -22px; }
.marquee span { display: inline-block; animation: slide 22s linear infinite; padding-left: 100%; }
@keyframes slide { to { transform: translateX(-100%); } }
.hero { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 26px; padding: 46px 0 34px; align-items: center; }
h1 { font-weight: 800; font-size: clamp(52px, 8.4vw, 102px); line-height: 0.88; letter-spacing: -0.055em; margin: 0 0 18px; text-transform: uppercase; }
h1 .outline { -webkit-text-stroke: 2.5px var(--ink); color: transparent; }
h1 .hi { background: var(--coral); border: var(--border); padding: 0 10px; display: inline-block; transform: rotate(-1.5deg); box-shadow: 5px 5px 0 var(--ink); }
.lede { font-size: 17px; max-width: 46ch; margin: 0 0 22px; font-weight: 500; }
.hero-card { background: var(--paper); border: var(--border); box-shadow: var(--shadow); border-radius: 16px; padding: 18px; transform: rotate(1.2deg); }
.hero-card h3 { margin: 0 0 10px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; }
.big-num { font-size: 64px; font-weight: 800; letter-spacing: -0.05em; line-height: 0.9; font-variant-numeric: tabular-nums; }
.tagrow { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
.tag { font-family: var(--mono); font-size: 11px; padding: 4px 8px; border: 2px solid var(--ink); border-radius: 6px; background: var(--mint); }
.tag.b { background: var(--yellow); } .tag.c { background: var(--coral); color: #0d0d0d; }
.section-title { display: flex; align-items: center; gap: 12px; font-weight: 800; font-size: 30px; letter-spacing: -0.04em; text-transform: uppercase; margin: 26px 0 14px; }
.section-title span { font-family: var(--mono); font-size: 12px; font-weight: 500; background: var(--ink); color: var(--bg); padding: 4px 8px; border-radius: 6px; letter-spacing: 0; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.card { border: var(--border); border-radius: 16px; background: var(--paper); padding: 18px; box-shadow: 5px 5px 0 var(--ink); display: flex; flex-direction: column; gap: 8px; min-height: 180px; }
.card:nth-child(2) { background: var(--yellow); color: #0d0d0d; }
.card:nth-child(3) { background: #4057ff; color: #fff; }
.card .idx { font-family: var(--mono); font-size: 12px; opacity: 0.7; }
.card h3 { margin: 0; font-size: 21px; font-weight: 800; letter-spacing: -0.03em; }
.card p { margin: 0; font-size: 13px; opacity: 0.86; flex: 1; }
.card .arrow { align-self: flex-start; border: 2px solid currentColor; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; font-size: 15px; }
.ticker-card { margin-top: 18px; background: var(--paper); border: var(--border); box-shadow: var(--shadow); border-radius: 16px; padding: 18px; }
.ticker-row { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: baseline; justify-content: space-between; border-bottom: 1.5px dashed var(--ink); padding: 9px 0; font-size: 14px; }
.ticker-row:last-child { border-bottom: 0; }
.ticker-row b { font-family: var(--mono); font-size: 13px; }
.ticker-row .up { color: #1a7f4b; font-weight: 700; }
.footer { margin-top: 44px; border-top: var(--border); padding-top: 14px; display: flex; justify-content: space-between; font-family: var(--mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; }
@media (max-width: 900px) {
  .hero { grid-template-columns: 1fr; padding-top: 30px; }
  .grid { grid-template-columns: 1fr; }
  .nav a { display: none; }
  h1 { font-size: 58px; }
}
@media (max-width: 640px) { .wrap { padding: 14px 14px 44px; } .marquee { margin: 0 -14px; } h1 { font-size: 46px; } .big-num { font-size: 50px; } }
@media (prefers-reduced-motion: reduce) { .marquee span { animation: none; padding-left: 0; } * { transition: none !important; } }
`,
  `
<div class="wrap">
  <header class="top">
    <div class="logo"><i></i> loud/clear</div>
    <nav class="nav"><a href="#work">Work</a><a href="#method">Method</a><a href="#log">Log</a><button class="pill-btn" data-action="book">Start a project</button></nav>
  </header>
  <div class="marquee"><span>STRATEGY · IDENTITY · PRODUCT · MOTION · BRUTAL KIT · MAKE IT LOUD ·</span></div>

  <section class="hero">
    <div>
      <h1>Make it <span class="hi">loud.</span><br><span class="outline">Make it clear.</span></h1>
      <p class="lede">A high-contrast studio page for launches, portfolios and big ideas — thick ink lines, punchy colour blocks and zero hesitation.</p>
      <div class="tagrow"><span class="tag">Brand</span><span class="tag b">Product</span><span class="tag c">Web</span><span class="tag">2026</span></div>
    </div>
    <aside class="hero-card">
      <h3>Now booking</h3>
      <div class="big-num" id="count">02</div>
      <p style="margin:8px 0 0;font-size:13px">slots open for spring projects. One call, one plan, zero fluff.</p>
      <div class="tagrow"><span class="tag b">6-week sprint</span><span class="tag">fixed scope</span></div>
    </aside>
  </section>

  <div class="section-title" id="work">Selected work <span>03</span></div>
  <section class="grid">
    <article class="card"><span class="idx">/ 01</span><h3>Signal Studio</h3><p>Identity system + launch site for an audio hardware label. Bold type, honest grain, fast pages.</p><button class="arrow" aria-label="Open case study" data-action="signal">↗</button></article>
    <article class="card"><span class="idx">/ 02</span><h3>Daily Bread</h3><p>A neighbourhood bakery with an attitude: sticker packaging, loud menus, sold-out weekends.</p><button class="arrow" aria-label="Open case study" data-action="bread">↗</button></article>
    <article class="card"><span class="idx">/ 03</span><h3>Halfcourt</h3><p>Product site for a basketball analytics tool — charts that feel like courtside seats.</p><button class="arrow" aria-label="Open case study" data-action="court">↗</button></article>
  </section>

  <div class="section-title" id="log">Studio log</div>
  <section class="ticker-card" id="method">
    <div class="ticker-row"><span>01 — Kickoff workshop</span><b>2h</b><span class="up">BOOKED ✓</span></div>
    <div class="ticker-row"><span>02 — Visual directions</span><b>3 options</b><span class="up">PICK 1</span></div>
    <div class="ticker-row"><span>03 — Build & polish</span><b>2 weeks</b><span>OPEN</span></div>
    <div class="ticker-row"><span>04 — Launch</span><b>1 day</b><span>OPEN</span></div>
  </section>

  <footer class="footer"><span>loud/clear — brutal kit</span><span>Swap in your content</span></footer>
</div>
`,
  `
document.querySelectorAll('[data-action]').forEach(function (b) {
  b.addEventListener('click', function () {
    if (window.sendPrompt) window.sendPrompt('Let us discuss: ' + (b.getAttribute('data-action') || 'project'));
  });
});
var el = document.getElementById('count');
if (el) { var n = 2; setInterval(function () { n = n === 0 ? 2 : n - 1; el.textContent = n < 10 ? '0' + n : '' + n; }, 2600); }
`,
)

/* ───────────────────────── 4. TERMINAL — pro data / trading desk ───────────────────────── */
const TERMINAL = doc(
  'terminal',
  'Terminal page',
  `
:root {
  --bg: #f6f8fb; --panel: #ffffff; --panel-2: #eef2f7; --ink: #0f172a; --muted: #64748b; --line: rgba(15, 23, 42, 0.12);
  --up: #0e9f6e; --down: #d92d20; --amber: #c27803; --accent: #2563eb; --grid: rgba(15, 23, 42, 0.05);
  --sans: 'DM Sans', system-ui, sans-serif; --serif: 'Crimson Text', Georgia, serif; --mono: 'DM Mono', ui-monospace, monospace;
}
:root[data-theme="dark"] {
  --bg: #080b12; --panel: #0e1420; --panel-2: #131b2a; --ink: #e7edf7; --muted: #8493ad; --line: rgba(231, 237, 247, 0.1);
  --up: #34d399; --down: #fb7185; --amber: #fbbf24; --accent: #60a5fa; --grid: rgba(231, 237, 247, 0.05);
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: var(--sans); color: var(--ink); background: var(--bg); background-image: linear-gradient(var(--grid) 1px, transparent 1px), linear-gradient(90deg, var(--grid) 1px, transparent 1px); background-size: 28px 28px; line-height: 1.45; }
.wrap { max-width: 1240px; margin: 0 auto; padding: 16px 22px 56px; }
.ticker { display: flex; gap: 22px; overflow-x: auto; padding: 8px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); font-family: var(--mono); font-size: 11.5px; white-space: nowrap; }
.ticker b { font-weight: 400; color: var(--muted); margin-right: 5px; }
.ticker .u { color: var(--up); } .ticker .d { color: var(--down); }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 0 14px; }
.title { display: flex; align-items: center; gap: 10px; }
.live { width: 8px; height: 8px; border-radius: 50%; background: var(--up); box-shadow: 0 0 0 4px color-mix(in srgb, var(--up) 20%, transparent); }
h1 { font-size: 20px; font-weight: 600; letter-spacing: -0.02em; margin: 0; }
.sub { color: var(--muted); font-size: 12px; margin-top: 2px; }
.controls { display: flex; gap: 6px; flex-wrap: wrap; }
.chip { font-family: var(--sans); font-size: 12px; padding: 6px 11px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel); color: var(--muted); cursor: pointer; }
.chip[aria-pressed="true"] { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 12px; margin-top: 14px; }
.tile { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; position: relative; overflow: hidden; }
.tile.hero-kpi { grid-column: span 5; } .tile.chart { grid-column: span 7; } .tile.c3 { grid-column: span 3; } .tile.c4 { grid-column: span 4; } .tile.c6 { grid-column: span 6; } .tile.c12 { grid-column: span 12; }
.label { font-family: var(--mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); }
.big { font-size: 44px; font-weight: 600; letter-spacing: -0.04em; line-height: 1; margin: 8px 0 4px; font-variant-numeric: tabular-nums; }
.big small { font-size: 15px; color: var(--muted); font-weight: 400; letter-spacing: 0; }
.delta { display: inline-flex; align-items: center; gap: 4px; font-family: var(--mono); font-size: 11.5px; padding: 3px 7px; border-radius: 6px; }
.delta.up { color: var(--up); background: color-mix(in srgb, var(--up) 12%, transparent); }
.delta.down { color: var(--down); background: color-mix(in srgb, var(--down) 12%, transparent); }
.kpi-sm .val { font-size: 24px; font-weight: 600; letter-spacing: -0.03em; margin-top: 6px; font-variant-numeric: tabular-nums; }
.spark { display: block; width: 100%; height: 42px; margin-top: 8px; }
.chart-svg { width: 100%; height: auto; display: block; margin-top: 8px; }
.legend { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 8px; font-family: var(--mono); font-size: 11px; color: var(--muted); }
.legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; }
.tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 6px; }
.tbl th { text-align: left; font-weight: 500; font-family: var(--mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); padding: 6px 8px; border-bottom: 1px solid var(--line); }
.tbl td { padding: 7px 8px; border-bottom: 1px solid var(--line); }
.tbl td.num { text-align: right; font-family: var(--mono); font-variant-numeric: tabular-nums; }
.tbl tr:last-child td { border-bottom: 0; }
.pos { color: var(--up); } .neg { color: var(--down); }
.heat { display: grid; grid-template-columns: repeat(12, 1fr); gap: 4px; margin-top: 12px; }
.heat i { aspect-ratio: 1; border-radius: 3px; background: color-mix(in srgb, var(--up) 14%, transparent); }
.heat i.l1 { background: color-mix(in srgb, var(--up) 34%, transparent); } .heat i.l2 { background: color-mix(in srgb, var(--up) 58%, transparent); } .heat i.l3 { background: var(--up); } .heat i.n { background: var(--panel-2); }
.risk { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.risk-row { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.risk-row .name { width: 92px; color: var(--muted); font-family: var(--mono); font-size: 11px; }
.risk-row .track { flex: 1; height: 7px; border-radius: 5px; background: var(--panel-2); overflow: hidden; }
.risk-row .track i { display: block; height: 100%; border-radius: 5px; }
.risk-row b { width: 38px; text-align: right; font-family: var(--mono); font-weight: 400; font-size: 11px; }
.footer { margin-top: 22px; display: flex; justify-content: space-between; color: var(--muted); font-family: var(--mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; }
@media (max-width: 900px) {
  .tile.hero-kpi, .tile.chart, .tile.c7 { grid-column: span 12; }
  .tile.c3 { grid-column: span 6; } .tile.c4 { grid-column: span 6; } .tile.c6 { grid-column: span 12; }
}
@media (max-width: 640px) { .wrap { padding: 10px 12px 40px; } .tile.c3, .tile.c4 { grid-column: span 12; } .big { font-size: 36px; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`,
  `
<div class="wrap">
  <div class="ticker" aria-label="Market ticker">
    <span><b>SPX</b><span class="u">+0.42%</span></span><span><b>NDX</b><span class="u">+0.81%</span></span><span><b>EUR/USD</b><span class="d">-0.12%</span></span><span><b>GOLD</b><span class="u">+0.34%</span></span><span><b>BTC</b><span class="d">-1.24%</span></span><span><b>VIX</b><span class="u">14.6</span></span>
  </div>

  <header class="top">
    <div class="title">
      <span class="live"></span>
      <div><h1>Desk Overview</h1><div class="sub">Session metrics · live draft</div></div>
    </div>
    <div class="controls" id="filters">
      <button class="chip" data-range="1W" aria-pressed="false">1W</button>
      <button class="chip" data-range="1M" aria-pressed="true">1M</button>
      <button class="chip" data-range="3M" aria-pressed="false">3M</button>
      <button class="chip" data-range="YTD" aria-pressed="false">YTD</button>
    </div>
  </header>

  <main class="grid">
    <section class="tile hero-kpi">
      <div class="label">Net P&amp;L · selected range</div>
      <div class="big">$4,820<small> .50</small></div>
      <span class="delta up" id="delta">▲ +$1,240 · +34.6%</span>
      <div class="risk">
        <div class="risk-row"><span class="name">WIN RATE</span><span class="track"><i style="width:64%;background:var(--up)"></i></span><b>64%</b></div>
        <div class="risk-row"><span class="name">AVG R:R</span><span class="track"><i style="width:72%;background:var(--accent)"></i></span><b>2.3R</b></div>
        <div class="risk-row"><span class="name">MAX DD</span><span class="track"><i style="width:18%;background:var(--down)"></i></span><b>-4.1%</b></div>
      </div>
    </section>

    <section class="tile chart">
      <div class="label">Equity curve</div>
      <svg class="chart-svg" viewBox="0 0 620 200" role="img" aria-label="Equity curve, rising">
        <defs><linearGradient id="fillG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--up)" stop-opacity="0.26"/><stop offset="100%" stop-color="var(--up)" stop-opacity="0"/></linearGradient></defs>
        <g stroke="var(--line)" stroke-width="1"><line x1="0" y1="40" x2="620" y2="40"/><line x1="0" y1="100" x2="620" y2="100"/><line x1="0" y1="160" x2="620" y2="160"/></g>
        <path d="M0,150 C70,140 100,122 150,128 C210,135 250,92 300,100 C360,110 390,72 440,64 C490,56 540,34 620,22 L620,200 L0,200 Z" fill="url(#fillG)"/>
        <path d="M0,150 C70,140 100,122 150,128 C210,135 250,92 300,100 C360,110 390,72 440,64 C490,56 540,34 620,22" fill="none" stroke="var(--up)" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="620" cy="22" r="4" fill="var(--up)"/>
        <text x="8" y="16" font-family="'DM Mono', monospace" font-size="10" fill="var(--muted)">EQUITY · 30D</text>
      </svg>
      <div class="legend"><span><i style="background:var(--up)"></i>Equity</span><span><i style="background:var(--accent)"></i>Benchmark</span><span style="margin-left:auto">+34.6% vs +8.2%</span></div>
    </section>

    <section class="tile c3 kpi-sm"><div class="label">Trades</div><div class="val">18</div><div class="spark"><svg viewBox="0 0 120 42" width="100%" height="42" preserveAspectRatio="none"><polyline points="0,32 20,28 40,34 60,20 80,24 100,10 120,14" fill="none" stroke="var(--accent)" stroke-width="2"/></svg></div></section>
    <section class="tile c3 kpi-sm"><div class="label">Win rate</div><div class="val">64<span style="font-size:13px;color:var(--muted)">%</span></div><div class="spark"><svg viewBox="0 0 120 42" width="100%" height="42" preserveAspectRatio="none"><polyline points="0,30 20,26 40,28 60,18 80,20 100,12 120,15" fill="none" stroke="var(--up)" stroke-width="2"/></svg></div></section>
    <section class="tile c3 kpi-sm"><div class="label">Avg hold</div><div class="val">42m</div><div class="spark"><svg viewBox="0 0 120 42" width="100%" height="42" preserveAspectRatio="none"><polyline points="0,26 20,28 40,22 60,24 80,18 100,20 120,16" fill="none" stroke="var(--muted)" stroke-width="2"/></svg></div></section>
    <section class="tile c3 kpi-sm"><div class="label">Profit factor</div><div class="val">1.92</div><div class="spark"><svg viewBox="0 0 120 42" width="100%" height="42" preserveAspectRatio="none"><polyline points="0,32 20,25 40,29 60,19 80,21 100,13 120,11" fill="none" stroke="var(--up)" stroke-width="2"/></svg></div></section>

    <section class="tile c7">
      <div class="label">Recent trades</div>
      <table class="tbl">
        <thead><tr><th>Symbol</th><th>Side</th><th>Setup</th><th class="num">P&amp;L</th><th class="num">R</th></tr></thead>
        <tbody>
          <tr><td>NVDA</td><td>Long</td><td>VWAP reclaim</td><td class="num pos">+$620</td><td class="num pos">+2.1R</td></tr>
          <tr><td>ES</td><td>Short</td><td>Failed breakout</td><td class="num pos">+$410</td><td class="num pos">+1.4R</td></tr>
          <tr><td>EURUSD</td><td>Long</td><td>London sweep</td><td class="num neg">-$180</td><td class="num neg">-1.0R</td></tr>
          <tr><td>GOLD</td><td>Long</td><td>Range break</td><td class="num pos">+$390</td><td class="num pos">+1.8R</td></tr>
        </tbody>
      </table>
    </section>

    <section class="tile c5">
      <div class="label">Consistency heatmap</div>
      <div class="heat" aria-label="Daily activity heatmap"><i></i><i class="l2"></i><i></i><i class="n"></i><i class="l1"></i><i class="l3"></i><i></i><i class="l1"></i><i class="n"></i><i class="l2"></i><i class="l3"></i><i class="n"></i><i class="l1"></i><i class="l3"></i><i class="l2"></i><i class="n"></i><i class="l3"></i><i class="l2"></i><i class="l1"></i><i></i><i class="l3"></i><i class="l2"></i><i class="l1"></i><i class="n"></i></div>
    </section>

    <section class="tile c12">
      <div class="label">Open risk</div>
      <div class="risk">
        <div class="risk-row"><span class="name">TECH</span><span class="track"><i style="width:38%;background:var(--down)"></i></span><b>1.2%</b></div>
        <div class="risk-row"><span class="name">INDEX</span><span class="track"><i style="width:22%;background:var(--amber)"></i></span><b>0.7%</b></div>
        <div class="risk-row"><span class="name">FX</span><span class="track"><i style="width:12%;background:var(--up)"></i></span><b>0.4%</b></div>
      </div>
    </section>
  </main>

  <footer class="footer"><span>Terminal kit · data deck</span><span>Replace with your symbols and metrics</span></footer>
</div>
`,
  `
var chips = Array.prototype.slice.call(document.querySelectorAll('#filters .chip'));
chips.forEach(function (c) {
  c.addEventListener('click', function () {
    chips.forEach(function (x) { x.setAttribute('aria-pressed', x === c ? 'true' : 'false'); });
    var el = document.getElementById('delta');
    if (!el) return;
    var map = { '1W': '▲ +$310 · +6.8%', '1M': '▲ +$1,240 · +34.6%', '3M': '▲ +$2,980 · +61.2%', 'YTD': '▲ +$4,820 · +102.4%' };
    el.textContent = map[c.getAttribute('data-range')] || '';
  });
});
`,
)

/* ───────────────────────── 5. PAPER — field journal / planner ───────────────────────── */
const PAPER = doc(
  'paper',
  'Field journal page',
  `
:root {
  --page: #f7f3ea; --paper: #fffcf5; --ink: #23201a; --muted: #776b5c; --line: #d9cfbe;
  --accent: #2f6b4f; --accent-2: #c96f3b; --tape: rgba(201, 169, 110, 0.45); --stamp: #b24a3a;
  --serif: 'Crimson Text', Georgia, serif; --sans: 'DM Sans', system-ui, sans-serif; --mono: 'DM Mono', ui-monospace, monospace;
}
:root[data-theme="dark"] {
  --page: #16130e; --paper: #201c15; --ink: #efe6d6; --muted: #ab9d86; --line: #3a3327;
  --accent: #7ec39b; --accent-2: #e69a64; --tape: rgba(190, 156, 95, 0.32); --stamp: #e07a63;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: var(--sans); color: var(--ink); background: var(--page); line-height: 1.55;
  background-image: linear-gradient(rgba(120, 100, 70, 0.06) 1px, transparent 1px); background-size: 100% 28px;
}
.wrap { max-width: 1100px; margin: 0 auto; padding: 26px 26px 64px; }
.head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; border-bottom: 2px solid var(--ink); padding-bottom: 12px; }
.head h1 { font-family: var(--serif); font-weight: 400; font-size: clamp(34px, 5vw, 58px); line-height: 0.98; letter-spacing: -0.02em; margin: 0; }
.head .meta { text-align: right; font-family: var(--mono); font-size: 11px; color: var(--muted); line-height: 1.8; }
.stamp { display: inline-block; border: 2px solid var(--stamp); color: var(--stamp); font-family: var(--mono); font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; padding: 3px 8px; border-radius: 6px; transform: rotate(-3deg); }
.intro { display: grid; grid-template-columns: 1.4fr 0.6fr; gap: 26px; align-items: center; padding: 26px 0 10px; }
.intro p { font-family: var(--serif); font-size: 20px; line-height: 1.45; margin: 0; color: var(--ink); max-width: 58ch; }
.intro p em { font-style: italic; color: var(--accent); }
.goal-note { position: relative; background: var(--paper); border: 1px solid var(--line); padding: 18px 18px 16px; border-radius: 4px; transform: rotate(1.2deg); box-shadow: 3px 5px 0 rgba(35, 32, 26, 0.12); }
.goal-note::before { content: ""; position: absolute; top: -10px; left: 22px; width: 64px; height: 18px; background: var(--tape); transform: rotate(-4deg); }
.goal-note h3 { margin: 0 0 8px; font-family: var(--mono); font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); font-weight: 400; }
.goal-note textarea { width: 100%; min-height: 78px; border: 0; background: transparent; font-family: var(--serif); font-size: 17px; line-height: 1.4; color: var(--ink); resize: vertical; outline: none; }
.goal-note textarea::placeholder { color: var(--muted); font-style: italic; }
.week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; margin-top: 24px; }
.day { background: var(--paper); border: 1px solid var(--line); border-radius: 6px; padding: 12px 10px 10px; min-height: 168px; display: flex; flex-direction: column; gap: 8px; box-shadow: 2px 3px 0 rgba(35, 32, 26, 0.08); }
.day .dow { font-family: var(--mono); font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); display: flex; justify-content: space-between; align-items: center; }
.day .dow b { font-family: var(--serif); font-size: 20px; font-weight: 400; letter-spacing: 0; color: var(--ink); }
.day ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.day li { font-size: 12.5px; line-height: 1.35; display: flex; gap: 6px; align-items: flex-start; }
.day li::before { content: ""; width: 9px; height: 9px; border: 1.5px solid var(--muted); border-radius: 2px; margin-top: 3px; flex: none; }
.day.today { border-color: var(--accent); box-shadow: 2px 3px 0 color-mix(in srgb, var(--accent) 40%, transparent); }
.day.today .dow b { color: var(--accent); }
.day .done { font-family: var(--mono); font-size: 10px; color: var(--muted); border-top: 1px dashed var(--line); padding-top: 6px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 26px; }
.panel { background: var(--paper); border: 1px solid var(--line); border-radius: 6px; padding: 18px; box-shadow: 3px 4px 0 rgba(35, 32, 26, 0.1); }
.panel h2 { font-family: var(--serif); font-weight: 400; font-size: 26px; margin: 0 0 10px; letter-spacing: -0.01em; }
.habits { display: flex; flex-direction: column; gap: 8px; }
.habit { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13.5px; padding: 7px 0; border-bottom: 1px dashed var(--line); }
.habit:last-child { border-bottom: 0; }
.dots { display: flex; gap: 5px; }
.dot { width: 22px; height: 22px; border-radius: 50%; border: 1.5px solid var(--line); background: transparent; cursor: pointer; padding: 0; font-family: var(--mono); font-size: 9px; color: var(--muted); display: grid; place-items: center; }
.dot.on { background: var(--accent); border-color: var(--accent); color: #fff; }
:root[data-theme="dark"] .dot.on { color: #16130e; }
.panel p { font-size: 13px; color: var(--muted); margin: 0; }
.panel .list { margin: 10px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 9px; font-size: 13.5px; }
.panel .list li { display: flex; gap: 9px; }
.panel .list li span.n { font-family: var(--mono); font-size: 11px; color: var(--accent-2); }
.footer { margin-top: 40px; display: flex; justify-content: space-between; font-family: var(--mono); font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); border-top: 1px solid var(--line); padding-top: 12px; }
@media (max-width: 900px) {
  .intro { grid-template-columns: 1fr; }
  .week { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .two { grid-template-columns: 1fr; }
}
@media (max-width: 640px) { .wrap { padding: 18px 14px 46px; } .week { grid-template-columns: repeat(2, minmax(0, 1fr)); } .head { flex-direction: column; align-items: flex-start; } .head .meta { text-align: left; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`,
  `
<div class="wrap">
  <header class="head">
    <div>
      <h1>This week, on purpose.</h1>
      <div class="meta" style="margin-top:8px">Field journal · week 12 · keep it light</div>
    </div>
    <div class="meta"><span class="stamp">No. 02</span><br>printed on paper, kept in pixels</div>
  </header>

  <section class="intro">
    <p>Seven small days, one clear intention. Write the gentle plan in pencil — <em>tick it off slowly.</em> Everything here saves between visits.</p>
    <div class="goal-note">
      <h3>One thing that matters this week</h3>
      <textarea id="goal" placeholder="Write it in a single sentence…"></textarea>
    </div>
  </section>

  <section class="week" aria-label="Weekly plan">
    <article class="day"><div class="dow"><span>Mon</span><b>12</b></div><ul><li>Focus block 9:00–10:30</li><li>Walk without phone</li></ul><div class="done">2 notes</div></article>
    <article class="day"><div class="dow"><span>Tue</span><b>13</b></div><ul><li>Study — one chapter</li><li>Call someone you like</li></ul><div class="done">1 note</div></article>
    <article class="day today"><div class="dow"><span>Wed</span><b>14</b></div><ul><li>Deep work before noon</li><li>Gym · upper body</li><li>Early cooking</li></ul><div class="done">today</div></article>
    <article class="day"><div class="dow"><span>Thu</span><b>15</b></div><ul><li>Review notes aloud</li><li>Plan weekend</li></ul><div class="done">1 note</div></article>
    <article class="day"><div class="dow"><span>Fri</span><b>16</b></div><ul><li>Ship one small thing</li><li>Evening offline</li></ul><div class="done">—</div></article>
    <article class="day"><div class="dow"><span>Sat</span><b>17</b></div><ul><li>Long walk / film</li><li>No feeds</li></ul><div class="done">—</div></article>
    <article class="day"><div class="dow"><span>Sun</span><b>18</b></div><ul><li>Slow reset</li><li>Pick 3 wins</li></ul><div class="done">—</div></article>
  </section>

  <section class="two">
    <article class="panel">
      <h2>Habit dots</h2>
      <p>Tap the circles for the last seven days — saved automatically.</p>
      <div class="habits" id="habits">
        <div class="habit"><span>Wake before 8</span><span class="dots" data-h="wake"></span></div>
        <div class="habit"><span>Walk 20 minutes</span><span class="dots" data-h="walk"></span></div>
        <div class="habit"><span>Read, not scroll</span><span class="dots" data-h="read"></span></div>
        <div class="habit"><span>Lights out by 23:30</span><span class="dots" data-h="sleep"></span></div>
      </div>
    </article>
    <article class="panel">
      <h2>Notes &amp; ideas</h2>
      <ul class="list">
        <li><span class="n">01</span><span>Keep mornings empty — they fill themselves.</span></li>
        <li><span class="n">02</span><span>Finish the chapter before choosing the next book.</span></li>
        <li><span class="n">03</span><span>One phone-free hour after dinner.</span></li>
      </ul>
      <p style="margin-top:12px">A quiet journal should feel like a desk you want to return to — not a form to fill in.</p>
    </article>
  </section>

  <footer class="footer"><span>Field journal kit</span><span>Fill in your own week</span></footer>
</div>
`,
  `
var store = window.page && window.page.storage ? window.page.storage : null;
var goal = document.getElementById('goal');
var days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
function build(state) {
  document.querySelectorAll('.dots').forEach(function (wrap) {
    var key = wrap.getAttribute('data-h');
    wrap.textContent = '';
    days.forEach(function (d, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'dot'; b.textContent = d; b.setAttribute('aria-label', key + ' day ' + (i + 1));
      var on = !!(state && state['dot_' + key + '_' + i]);
      if (on) b.classList.add('on');
      b.addEventListener('click', function () {
        var next = !b.classList.contains('on');
        if (next) b.classList.add('on'); else b.classList.remove('on');
        if (store) store.list().then(function (cur) { var p = {}; p['dot_' + key + '_' + i] = next; return store.set('journal', Object.assign({}, cur || {}, p)); }).catch(function () {});
      });
      wrap.appendChild(b);
    });
  });
  if (goal && state && typeof state.goal === 'string') goal.value = state.goal;
}
if (store) {
  store.list().then(function (all) { build(all || {}); }).catch(function () { build({}); });
  if (goal) goal.addEventListener('input', function () { store.set('goal', goal.value).catch(function () {}); });
} else { build({}); }
`,
)

/* ───────────────────────── 6. CANDY — playful soft / learning ───────────────────────── */
const CANDY = doc(
  'candy',
  'Candy page',
  `
:root {
  --bg: #fff7ee; --ink: #27213b; --muted: #6f6886; --card: #ffffff; --line: rgba(39, 33, 59, 0.1);
  --sky: #8ad7ff; --grape: #9b7bff; --peach: #ffb38a; --lime: #b6ed6f; --pink: #ff8fc0; --sun: #ffd95a;
  --sans: 'DM Sans', system-ui, sans-serif; --serif: 'Crimson Text', Georgia, serif; --mono: 'DM Mono', ui-monospace, monospace;
  --shadow: 0 16px 34px -18px rgba(74, 49, 120, 0.35);
}
:root[data-theme="dark"] {
  --bg: #15112a; --ink: #f3efff; --muted: #a79ec9; --card: #1e1938; --line: rgba(243, 239, 255, 0.12);
  --sky: #6cc4f5; --grape: #a98cff; --peach: #ff9f70; --lime: #9fe05d; --pink: #ff85bb; --sun: #ffd45e;
  --shadow: 0 20px 40px -20px rgba(0, 0, 0, 0.65);
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: var(--sans); color: var(--ink); line-height: 1.55; background:
  radial-gradient(42% 36% at 8% 0%, color-mix(in srgb, var(--sky) 45%, transparent), transparent 70%),
  radial-gradient(38% 34% at 96% 8%, color-mix(in srgb, var(--pink) 36%, transparent), transparent 70%),
  radial-gradient(46% 42% at 70% 100%, color-mix(in srgb, var(--lime) 32%, transparent), transparent 70%),
  var(--bg); min-height: 100vh; }
.wrap { max-width: 1080px; margin: 0 auto; padding: 24px 24px 64px; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 0 20px; }
.logo { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; letter-spacing: -0.02em; font-size: 18px; }
.blob { width: 26px; height: 26px; border-radius: 46% 54% 60% 40% / 48% 44% 56% 52%; background: linear-gradient(135deg, var(--grape), var(--pink)); box-shadow: 0 6px 14px -6px var(--grape); }
.pill { border: 0; border-radius: 999px; padding: 9px 16px; font: inherit; font-size: 13px; font-weight: 600; background: var(--card); color: var(--ink); border: 1px solid var(--line); cursor: pointer; box-shadow: var(--shadow); }
.pill.primary { background: var(--ink); color: var(--bg); border-color: transparent; }
.hero { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 26px; align-items: center; padding: 24px 0 12px; }
.chip { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; padding: 5px 11px; border-radius: 999px; background: color-mix(in srgb, var(--sun) 70%, transparent); color: #27213b; }
h1 { font-size: clamp(38px, 6vw, 64px); line-height: 1.02; letter-spacing: -0.045em; margin: 12px 0 12px; font-weight: 800; }
h1 .grad { background: linear-gradient(100deg, var(--grape), var(--pink), var(--peach)); -webkit-background-clip: text; background-clip: text; color: transparent; }
.lede { color: var(--muted); font-size: 16px; margin: 0 0 18px; max-width: 44ch; }
.hero-art { background: var(--card); border: 1px solid var(--line); border-radius: 34px; padding: 22px; box-shadow: var(--shadow); transform: rotate(1deg); }
.streak { display: flex; align-items: center; gap: 14px; }
.streak .num { font-size: 52px; font-weight: 800; letter-spacing: -0.05em; line-height: 1; }
.streak p { margin: 0; font-size: 12.5px; color: var(--muted); }
.art-svg { width: 100%; height: auto; display: block; margin-top: 10px; }
.section-title { display: flex; align-items: center; justify-content: space-between; margin: 30px 0 12px; }
.section-title h2 { font-size: 22px; letter-spacing: -0.03em; margin: 0; font-weight: 800; }
.cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 24px; padding: 18px; box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 8px; }
.card .ico { width: 38px; height: 38px; border-radius: 14px; display: grid; place-items: center; font-size: 18px; }
.card:nth-child(1) .ico { background: color-mix(in srgb, var(--sky) 55%, transparent); }
.card:nth-child(2) .ico { background: color-mix(in srgb, var(--lime) 60%, transparent); }
.card:nth-child(3) .ico { background: color-mix(in srgb, var(--pink) 45%, transparent); }
.card h3 { margin: 2px 0 0; font-size: 16px; letter-spacing: -0.02em; font-weight: 700; }
.card p { margin: 0; font-size: 13px; color: var(--muted); }
.toggle { margin-top: 6px; align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; border: 0; background: color-mix(in srgb, var(--bg) 55%, var(--card)); border: 1px solid var(--line); border-radius: 999px; padding: 6px 10px 6px 6px; font: inherit; font-size: 12px; font-weight: 600; color: var(--ink); cursor: pointer; }
.toggle .k { width: 22px; height: 22px; border-radius: 50%; background: var(--sun); display: grid; place-items: center; font-size: 12px; transition: transform 150ms ease; }
.toggle[aria-pressed="true"] { background: var(--lime); color: #27213b; border-color: transparent; }
.toggle[aria-pressed="true"] .k { background: #fff; transform: scale(1.05); }
.quiz { margin-top: 26px; background: var(--card); border: 1px solid var(--line); border-radius: 28px; padding: 20px 22px; box-shadow: var(--shadow); }
.quiz h2 { margin: 0 0 4px; font-size: 20px; letter-spacing: -0.02em; }
.quiz .q { font-size: 15px; font-weight: 600; margin: 12px 0 10px; }
.answers { display: flex; gap: 8px; flex-wrap: wrap; }
.ans { font: inherit; font-size: 13px; font-weight: 600; padding: 9px 14px; border-radius: 14px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); cursor: pointer; }
.ans:hover { border-color: var(--grape); }
.ans.right { background: var(--lime); color: #27213b; border-color: transparent; }
.ans.wrong { background: color-mix(in srgb, var(--pink) 40%, transparent); }
.quiz .fb { margin: 10px 0 0; font-size: 13px; color: var(--muted); min-height: 20px; }
.footer { margin-top: 38px; display: flex; justify-content: space-between; color: var(--muted); font-size: 12px; flex-wrap: wrap; gap: 8px; }
@media (max-width: 900px) {
  .hero { grid-template-columns: 1fr; }
  .cards { grid-template-columns: 1fr; }
}
@media (max-width: 640px) { .wrap { padding: 14px 14px 44px; } h1 { font-size: 40px; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`,
  `
<div class="wrap">
  <header class="top">
    <div class="logo"><span class="blob"></span> tiny wins</div>
    <button class="pill primary" data-action="new">New habit</button>
  </header>

  <section class="hero">
    <div>
      <span class="chip">Day 7 streak · keep going</span>
      <h1>Small steps, <span class="grad">bright days.</span></h1>
      <p class="lede">A friendly little board for habits, flashcards and daily wins — soft shapes, loud progress, zero guilt.</p>
      <button class="pill" data-action="reset">Refresh today's plan</button>
    </div>
    <div class="hero-art">
      <div class="streak"><div class="num" id="streak">7</div><div><p><strong>day streak</strong><br>one tiny thing counts</p></div></div>
      <svg class="art-svg" viewBox="0 0 320 120" role="img" aria-label="Playful progress illustration">
        <rect x="8" y="16" width="64" height="84" rx="22" fill="var(--grape)" opacity="0.85"/>
        <rect x="82" y="34" width="64" height="66" rx="22" fill="var(--sky)" opacity="0.85"/>
        <rect x="156" y="24" width="64" height="76" rx="22" fill="var(--pink)" opacity="0.85"/>
        <rect x="230" y="44" width="64" height="56" rx="22" fill="var(--lime)" opacity="0.9"/>
        <circle cx="272" cy="30" r="13" fill="var(--sun)"/>
        <path d="M30 96 C80 60, 140 104, 190 78 S270 96, 304 88" fill="none" stroke="var(--ink)" stroke-width="3.5" stroke-linecap="round" opacity="0.75"/>
      </svg>
    </div>
  </section>

  <div class="section-title"><h2>Today's tiny wins</h2><span style="font-size:12px;color:var(--muted)">saved in page.storage</span></div>
  <section class="cards">
    <article class="card"><div class="ico">💧</div><h3>Drink water</h3><p>One glass before coffee, then one every hour.</p><button class="toggle" data-k="water" aria-pressed="false"><span class="k">✓</span>Done</button></article>
    <article class="card"><div class="ico">🌿</div><h3>Step outside</h3><p>Ten quiet minutes — no phone, just air.</p><button class="toggle" data-k="walk" aria-pressed="false"><span class="k">✓</span>Done</button></article>
    <article class="card"><div class="ico">📖</div><h3>Read one page</h3><p>Small enough to do; enough to keep the streak.</p><button class="toggle" data-k="read" aria-pressed="false"><span class="k">✓</span>Done</button></article>
  </section>

  <section class="quiz">
    <h2>Quick check-in</h2>
    <div class="q">Which habit stack is easiest to keep?</div>
    <div class="answers" id="answers">
      <button class="ans" data-ok="0">Big change on Monday</button>
      <button class="ans" data-ok="1">One tiny thing after coffee</button>
      <button class="ans" data-ok="0">Five new habits at once</button>
    </div>
    <p class="fb" id="fb" aria-live="polite"></p>
  </section>

  <footer class="footer"><span>Candy kit · soft &amp; playful</span><span>Replace with your habit, quiz or lesson</span></footer>
</div>
`,
  `
var store = window.page && window.page.storage ? window.page.storage : null;
var toggles = Array.prototype.slice.call(document.querySelectorAll('.toggle'));
function paintStreak() {
  var n = toggles.filter(function (t) { return t.getAttribute('aria-pressed') === 'true'; }).length;
  var el = document.getElementById('streak'); if (el) el.textContent = String(7 + n);
}
if (store) {
  store.list().then(function (all) { var s = all || {};
    toggles.forEach(function (t) {
      t.setAttribute('aria-pressed', s['candy_' + t.getAttribute('data-k')] ? 'true' : 'false');
      t.addEventListener('click', function () {
        var next = t.getAttribute('aria-pressed') !== 'true';
        t.setAttribute('aria-pressed', next ? 'true' : 'false');
        var patch = {}; patch['candy_' + t.getAttribute('data-k')] = next;
        store.list().then(function (cur) { return store.set('candy', Object.assign({}, cur || {}, patch)); }).catch(function () {});
        paintStreak();
      });
    });
    paintStreak();
  }).catch(function () {});
}
document.querySelectorAll('#answers .ans').forEach(function (b) {
  b.addEventListener('click', function () {
    document.querySelectorAll('#answers .ans').forEach(function (x) { x.classList.remove('right', 'wrong'); });
    if (b.getAttribute('data-ok') === '1') { b.classList.add('right'); document.getElementById('fb').textContent = 'Exactly — tiny and attached to a cue sticks best.'; }
    else { b.classList.add('wrong'); document.getElementById('fb').textContent = 'Try again: the smallest version wins.'; }
  });
});
`,
)

/* ───────────────────────── 7. SWISS — typographic grid ───────────────────────── */
const SWISS = doc(
  'swiss',
  'Swiss grid page',
  `
:root {
  --bg: #f1f0ec; --ink: #141414; --muted: #6a6a66; --line: rgba(20, 20, 20, 0.18); --red: #e8341c; --card: #faf9f6;
  --sans: 'DM Sans', Helvetica, Arial, sans-serif; --serif: 'Crimson Text', Georgia, serif; --mono: 'DM Mono', ui-monospace, monospace;
}
:root[data-theme="dark"] { --bg: #101010; --ink: #f1f0ec; --muted: #9b9b95; --line: rgba(241, 240, 236, 0.18); --red: #ff5338; --card: #171717; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: var(--sans); color: var(--ink); background: var(--bg); line-height: 1.4; }
.wrap { max-width: 1200px; margin: 0 auto; padding: 22px 26px 64px; }
.gridbar { display: grid; grid-template-columns: 120px 1fr; gap: 22px; border-top: 2px solid var(--ink); padding-top: 14px; }
.rail { font-family: var(--mono); font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); display: flex; flex-direction: column; gap: 18px; position: sticky; top: 18px; align-self: start; }
.rail b { color: var(--ink); font-weight: 500; }
.rail .dot { width: 7px; height: 7px; background: var(--red); display: inline-block; border-radius: 50%; margin-right: 6px; }
.main-head { display: grid; grid-template-columns: 1fr auto; gap: 18px; align-items: end; padding: 30px 0 22px; border-bottom: 1px solid var(--line); }
.kicker { font-family: var(--mono); font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--red); margin-bottom: 12px; }
h1 { font-weight: 600; font-size: clamp(46px, 8.2vw, 112px); line-height: 0.88; letter-spacing: -0.06em; margin: 0; }
h1 span { color: var(--red); }
.head-side { max-width: 260px; text-align: right; font-family: var(--serif); font-size: 17px; line-height: 1.35; color: var(--muted); padding-bottom: 8px; }
.rows { margin-top: 8px; }
.row { display: grid; grid-template-columns: 40px 1.4fr 1fr auto; gap: 18px; align-items: start; padding: 18px 0; border-bottom: 1px solid var(--line); }
.row .n { font-family: var(--mono); font-size: 11px; color: var(--muted); padding-top: 5px; }
.row h2 { font-size: clamp(22px, 2.6vw, 34px); font-weight: 600; letter-spacing: -0.035em; margin: 0; line-height: 1.04; }
.row p { margin: 0; font-size: 13.5px; color: var(--muted); line-height: 1.55; }
.row .meta { font-family: var(--mono); font-size: 11px; text-align: right; color: var(--muted); white-space: nowrap; padding-top: 6px; }
.row.active { background: var(--card); margin: 0 -12px; padding: 18px 12px; border-bottom-color: transparent; box-shadow: inset 3px 0 0 var(--red); }
.tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; background: var(--line); border: 1px solid var(--line); margin-top: 26px; }
.tile { background: var(--bg); padding: 16px 14px; min-height: 108px; display: flex; flex-direction: column; justify-content: space-between; }
.tile .v { font-weight: 600; font-size: 30px; letter-spacing: -0.05em; font-variant-numeric: tabular-nums; }
.tile .l { font-family: var(--mono); font-size: 10px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); }
.cta-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 26px; }
.cta { border: 0; background: var(--red); color: #fff; font: inherit; font-weight: 600; font-size: 14px; padding: 13px 20px; border-radius: 999px; cursor: pointer; }
.cta:hover { filter: brightness(1.08); }
.note { font-family: var(--mono); font-size: 10.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em; }
.footer { margin-top: 36px; display: flex; justify-content: space-between; border-top: 2px solid var(--ink); padding-top: 10px; font-family: var(--mono); font-size: 10px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em; }
@media (max-width: 900px) {
  .gridbar { grid-template-columns: 1fr; }
  .rail { flex-direction: row; flex-wrap: wrap; gap: 10px 16px; position: static; }
  .head-side { text-align: left; max-width: none; }
  .main-head { grid-template-columns: 1fr; }
  .row { grid-template-columns: 32px 1fr; gap: 10px; }
  .row p, .row .meta { grid-column: 2; text-align: left; }
  .tiles { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 640px) { .wrap { padding: 16px 16px 44px; } h1 { font-size: 48px; } .tiles { grid-template-columns: 1fr 1fr; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`,
  `
<div class="wrap">
  <div class="gridbar">
    <aside class="rail">
      <div><span class="dot"></span><b>Studio 24</b></div>
      <div>Selected work</div>
      <div>Index — 04</div>
      <div>Brno / Prague</div>
      <div style="margin-top:10px">Available for<br>new projects</div>
    </aside>
    <main>
      <header class="main-head">
        <div>
          <div class="kicker">Independent design practice</div>
          <h1>Clarity is a <span>choice.</span></h1>
        </div>
        <div class="head-side">We design quiet identities, sharp interfaces and pages that respect the reader.</div>
      </header>

      <section class="rows">
        <article class="row active"><div class="n">01</div><h2>Brand systems</h2><p>Identity, voice, type and the small rules that keep everything recognisable.</p><div class="meta">2026 · 04 projects</div></article>
        <article class="row"><div class="n">02</div><h2>Digital products</h2><p>Interfaces built around one clear decision per screen.</p><div class="meta">2025 · 09 projects</div></article>
        <article class="row"><div class="n">03</div><h2>Editorial &amp; print</h2><p>Books, catalogues and annual reports with generous margins.</p><div class="meta">2025 · 06 projects</div></article>
        <article class="row"><div class="n">04</div><h2>Design systems</h2><p>Reusable pieces that make teams faster and braver.</p><div class="meta">2024 · 03 projects</div></article>
      </section>

      <section class="tiles">
        <div class="tile"><div class="l">Projects</div><div class="v">22</div></div>
        <div class="tile"><div class="l">Years</div><div class="v">06</div></div>
        <div class="tile"><div class="l">Repeat clients</div><div class="v">78%</div></div>
        <div class="tile"><div class="l">Avg. reply</div><div class="v">1 day</div></div>
      </section>

      <div class="cta-row">
        <span class="note">Say hello — no long brief needed</span>
        <button class="cta" data-action="brief">Start a project</button>
      </div>

      <footer class="footer"><span>Swiss grid kit</span><span>Use your own studio name &amp; index</span></footer>
    </main>
  </div>
</div>
`,
  `
document.querySelectorAll('[data-action="brief"]').forEach(function (b) {
  b.addEventListener('click', function () { if (window.sendPrompt) window.sendPrompt('I would like to start a project like this'); });
});
`,
)

export const PAGE_KITS: PageKit[] = [
  {
    id: 'flowr',
    name: 'Flowr — default design system',
    vibe: 'The Flowr house style (v7 palette): upright Crimson Text headings (weight 500, 600 rare emphasis, never italic), DM Sans for every body text/button/label and table head, DM Mono for code/meta, dark mono app surfaces and hairlines, brand blue #2A78D6 only for links/primary buttons/selected pills/toggles/focus, at most one accent #e48921 (light #FA6A2B) moment per page — calm, editorial, readable in light and dark.',
    bestFor: ['EVERY page by default', 'dashboards', 'study pages', 'landing pages', 'calendars & planners', 'trading logs', 'trackers', 'travel pages'],
    signature: ['masthead rule + Crimson serif wordmark', 'upright Crimson Text H1 + DM Sans deck', 'hairline KPIs strip', 'flat mono cards and sentence-case DM Sans table heads', 'blue-fill notes checks and monochrome charts', 'blue only on actions/selected, one accent max'],
    avoid: 'do NOT use the other kits (aurora/brutal/terminal/paper/candy/swiss/editorial) unless the user explicitly asks for that alternate look — Flowr consistency is the default',
    starter: flowrKitStarter('flowr'),
  },
  {
    id: 'aurora',
    name: 'Aurora — liquid glass',
    vibe: 'Deep gradient atmosphere, glowing orbs, frosted glass bento tiles, serif-italic gradient headline, calm premium SaaS mood.',
    bestFor: ['dashboards', 'study hubs', 'product landing pages', 'personal home pages', 'goals & habit hubs'],
    signature: ['radial gradient mesh background', 'frosted glass nav pill', 'bento tiles (span-8/4/6)', 'SVG progress ring', 'gradient italic display line'],
    avoid: 'flat grey cards on plain white; no gradient? then pick swiss or editorial',
    starter: AURORA,
  },
  {
    id: 'editorial',
    name: 'Editorial — magazine / field notes',
    vibe: 'Warm paper texture, Crimson Text display serif, chapter numbers, drop cap, pull quote, margin checklist, hairline rules.',
    bestFor: ['study pages', 'reading notes', 'long-form explainers', 'math & science scrolls', 'travel essays', 'guides'],
    signature: ['masthead rule', 'asymmetric hero + margin note', 'drop cap paragraph', 'numbered chapter column', 'highlight marker + pull quote'],
    avoid: 'dashboard widgets; it is a reading layout',
    starter: EDITORIAL,
  },
  {
    id: 'brutal',
    name: 'Brutal — neo-brutalist pop',
    vibe: 'Acid yellow / cobalt / coral, thick ink borders, hard offset shadows, oversized uppercase display, marquee strip, sticker tags.',
    bestFor: ['landing pages', 'studio / portfolio pages', 'event or launch pages', 'bold personal sites', 'journey roadmaps'],
    signature: ['outlined display word', 'sticker chips', 'hard-shadow cards', 'scrolling marquee', 'nudge hover physics'],
    avoid: 'dense finance tables or quiet reading pages',
    starter: BRUTAL,
  },
  {
    id: 'terminal',
    name: 'Terminal — pro data desk',
    vibe: 'Deep navy / ink grid, monospace labels, green/red deltas, ticker strip, dense bento metrics, SVG chart, tables, heatmap.',
    bestFor: ['trading journals', 'finance dashboards', 'analytics', 'habits/streak analytics', 'experiment trackers', 'expense reports'],
    signature: ['scrolling ticker strip', 'big tabular lead metric + delta pill', 'SVG equity/line chart with fill gradient', 'risk/progress bars', 'heatmap grid'],
    avoid: 'soft lifestyle pages; keep it dense and precise',
    starter: TERMINAL,
  },
  {
    id: 'paper',
    name: 'Paper — field journal',
    vibe: 'Warm lined paper, taped sticky notes, serif editorials, ruled week columns, habit dot buttons, dashed dividers.',
    bestFor: ['weekly planners', 'calendars', 'routine pages', 'food / recipe journals', 'reading logs', 'travel plans'],
    signature: ['taped goal note (textarea)', '7-day ruled columns with today highlighted', 'habit dot row persisted', 'dashed dividers + stamp badge'],
    avoid: 'data-heavy charts; this one is tactile and calm',
    starter: PAPER,
  },
  {
    id: 'candy',
    name: 'Candy — playful soft',
    vibe: 'Pastel gradient blobs, rounded 24px cards, bright primary accents, friendly heavy display, emoji icons, playful SVG progress strip.',
    bestFor: ['habit trackers', 'quiz & flashcard pages', 'learning for kids/teens', 'wellness rituals', 'challenge boards'],
    signature: ['blob logo', 'gradient clipped headline', 'streak card with looping SVG path', 'pill toggles with pressed state', 'answer feedback buttons'],
    avoid: 'serious finance or formal reports',
    starter: CANDY,
  },
  {
    id: 'swiss',
    name: 'Swiss — typographic grid',
    vibe: 'Strict grid, giant tight-tracked grotesk headline, red single accent, numbered rows, vertical meta rail, hairline separators.',
    bestFor: ['portfolio / studio pages', 'architecture & interior projects', 'minimal product landing pages', 'indexes & catalogues', 'manifestos'],
    signature: ['sticky mono meta rail', 'oversized clamps headline with one red word', 'numbered service rows', '1px-gap stat tiles'],
    avoid: 'playful trackers; keep content structured and editorial',
    starter: SWISS,
  },
]

const KIT_ALIASES: Record<string, string> = {
  flowr: 'flowr', default: 'flowr', app: 'flowr', house: 'flowr',
  glass: 'aurora', liquid: 'aurora', gradient: 'aurora', bento: 'aurora', saas: 'aurora', dashboard: 'terminal', finance: 'terminal',
  trading: 'terminal', data: 'terminal', analytics: 'terminal', magazine: 'editorial', serif: 'editorial', study: 'editorial',
  reading: 'editorial', brutalism: 'brutal', 'neo-brutalist': 'brutal', pop: 'brutal', studio: 'brutal', journal: 'paper',
  zine: 'paper', planner: 'paper', warm: 'paper', playful: 'candy', soft: 'candy', pastel: 'candy', minimal: 'swiss', grid: 'swiss',
  typographic: 'swiss', clean: 'swiss',
}

export function getPageKit(style?: string | null): PageKit | null {
  const raw = (style ?? '').trim().toLowerCase()
  if (!raw) return null
  const id = PAGE_KITS.some((k) => k.id === raw) ? raw : (KIT_ALIASES[raw] ?? '')
  if (!id) return null
  return PAGE_KITS.find((k) => k.id === id) ?? null
}

/** Compact catalog for the tool error / prompt line. */
export function pageKitCatalog(): string {
  return PAGE_KITS.map((k) => `${k.id}${k.id === 'flowr' ? ' (DEFAULT)' : ''} — ${k.name}: ${k.vibe} Best for: ${k.bestFor.join(', ')}.`).join('\n')
}

/** One-line style index for the system prompt. */
export function pageKitPromptIndex(): string {
  return PAGE_KITS.map((k) => `${k.id}${k.id === 'flowr' ? ' (default)' : ''} (${k.bestFor.slice(0, 3).join(', ')})`).join(' · ')
}

/**
 * Render a ready-to-use starter for a page kit: style starter document, with the given title and
 * optional template marker. The agent is expected to adapt the content/sections to the request.
 */
export function pageKitDocument(style: string, opts: { title?: string; template?: string } = {}): string | null {
  const kit = getPageKit(style)
  if (!kit) return null
  let html = kit.starter
  if (opts.title) html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${opts.title.replace(/[<>&]/g, '')}</title>`)
  if (opts.template) html = html.replace(/(<meta charset="utf-8">)/i, `$1\n<meta name="flowr-template" content="${opts.template}">`)
  return html
}
