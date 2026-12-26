/**
 * Interactive Page presets (Visuals v2 step 2): instant, consistent starter templates with a
 * responsive Flowr page shell (centered 960–1040px, 24px padding, tokens only, breakpoints at 640px).
 * Picked from the empty IP workspace; the agent refines the page afterwards.
 */

export const PAGE_SHELL_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: var(--surface); }
  body { color: var(--text-primary); font-family: var(--font-sans); font-size: 14px; line-height: 1.55; -webkit-font-smoothing: antialiased; }
  .flowr-page { max-width: 960px; margin: 0 auto; padding: 32px 24px 56px; }
  .flowr-page.wide { max-width: 1040px; }
  h1, h2, h3 { margin: 0; font-weight: 500; letter-spacing: -0.01em; }
  h1 { font-size: 26px; line-height: 1.2; }
  h2 { font-size: 16px; }
  p { margin: 0; }
  .lede { color: var(--text-secondary); font-size: 14px; max-width: 62ch; margin-top: 6px; }
  .muted { color: var(--text-muted); font-size: 11.5px; }
  .head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 24px; }
  .section { margin-top: 28px; }
  .section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
  .grid { display: grid; gap: 12px; }
  .cols-4 { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
  .cols-3 { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
  .cols-2 { grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); }
  .card { background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--radius); padding: 14px 16px; }
  .card h3 { font-size: 12px; color: var(--text-muted); font-weight: 500; margin-bottom: 6px; }
  .stat { font-size: 24px; font-weight: 500; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); border-radius: 999px; padding: 2px 9px; font-size: 11px; color: var(--text-secondary); }
  .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 14px; border-radius: calc(var(--radius) - 3px); border: 1px solid var(--border); background: var(--surface-2); color: var(--text-primary); font: inherit; font-size: 13px; cursor: pointer; text-decoration: none; }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--surface); }
  .btn:hover { border-color: var(--text-muted); }
  .btn.primary:hover { filter: brightness(1.06); }
  .list { display: flex; flex-direction: column; gap: 8px; }
  .row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid var(--border); border-radius: calc(var(--radius) - 2px); background: var(--surface); }
  .bar { height: 6px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
  .bar > i { display: block; height: 100%; border-radius: 999px; background: var(--accent); }
  @media (max-width: 640px) {
    .flowr-page { padding: 20px 16px 40px; }
    h1 { font-size: 22px; }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`

function doc(opts: { title: string; template?: string; empty?: boolean; body: string; extraCss?: string; wide?: boolean }): string {
  const metas = [
    opts.template ? `<meta name="flowr-template" content="${opts.template}">` : '',
    opts.empty ? '<meta name="flowr-empty" content="1">' : '',
  ]
    .filter(Boolean)
    .join('\n')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${metas}
<title>${opts.title}</title>
<style>${PAGE_SHELL_CSS}${opts.extraCss ? `\n${opts.extraCss}` : ''}</style>
</head>
<body>
${opts.body}
</body>
</html>
`
}

export function blankPageHtml(): string {
  return doc({ title: 'Untitled Interactive', empty: true, body: '<main class="flowr-page"></main>' })
}

export function pageIsEmpty(code: string): boolean {
  return /<meta\s+name=["']flowr-empty["']/i.test(code || '')
}

export function pageTemplateName(code: string): string | null {
  const m = /<meta\s+name=["']flowr-template["'][^>]*content=["']([^"']+)["']/i.exec(code || '')
  return m ? m[1] : null
}

const DASHBOARD_BODY = `<main class="flowr-page">
  <header class="head">
    <div>
      <h1>Dashboard</h1>
      <p class="lede">A starting layout — ask the agent to connect real numbers, notes and tasks.</p>
    </div>
    <span class="pill">This week</span>
  </header>

  <section class="grid cols-4" aria-label="Key figures">
    <div class="card"><h3>Open tasks</h3><div class="stat">12</div><p class="muted">4 due today</p></div>
    <div class="card"><h3>Focus hours</h3><div class="stat">18.5</div><p class="muted">+2.4 vs last week</p></div>
    <div class="card"><h3>Notes edited</h3><div class="stat">27</div><p class="muted">5 new</p></div>
    <div class="card"><h3>Streak</h3><div class="stat">9 days</div><p class="muted">best: 14</p></div>
  </section>

  <section class="section grid cols-2" aria-label="Activity">
    <div class="card">
      <div class="section-head"><h2>Weekly activity</h2><span class="muted">hours</span></div>
      <svg viewBox="0 0 320 120" width="100%" height="120" role="img" aria-label="Weekly activity bar chart">
        <g fill="var(--border)">
          <rect x="8" y="62" width="26" height="48" rx="4"/><rect x="52" y="40" width="26" height="70" rx="4"/>
          <rect x="96" y="72" width="26" height="38" rx="4"/><rect x="140" y="24" width="26" height="86" rx="4"/>
          <rect x="184" y="50" width="26" height="60" rx="4"/><rect x="228" y="14" width="26" height="96" rx="4"/>
          <rect x="272" y="66" width="26" height="44" rx="4"/>
        </g>
        <g fill="var(--text-muted)" font-size="9" font-family="var(--font-mono)">
          <text x="21" y="118" text-anchor="middle">M</text><text x="65" y="118" text-anchor="middle">T</text>
          <text x="109" y="118" text-anchor="middle">W</text><text x="153" y="118" text-anchor="middle">T</text>
          <text x="197" y="118" text-anchor="middle">F</text><text x="241" y="118" text-anchor="middle">S</text>
          <text x="285" y="118" text-anchor="middle">S</text>
        </g>
      </svg>
    </div>
    <div class="card">
      <div class="section-head"><h2>Up next</h2><span class="muted">today</span></div>
      <div class="list">
        <div class="row"><span class="pill">09:00</span><span>Review notes and pick 3 priorities</span></div>
        <div class="row"><span class="pill">11:00</span><span>Deep work block</span></div>
        <div class="row"><span class="pill">16:00</span><span>Weekly review</span></div>
      </div>
    </div>
  </section>

  <section class="section" aria-label="Progress">
    <div class="section-head"><h2>Monthly goal</h2><span class="muted">68%</span></div>
    <div class="card">
      <div class="bar"><i style="width:68%"></i></div>
      <p class="muted" style="margin-top:8px">Ask the agent to replace these sample figures with your real vault data.</p>
    </div>
  </section>
</main>`

const CALENDAR_BODY = `<main class="flowr-page">
  <header class="head">
    <div>
      <h1>Calendar</h1>
      <p class="lede">Plan the week — ask the agent to fill it from your tasks and notes.</p>
    </div>
    <span class="pill">December 2026</span>
  </header>

  <section class="grid cols-2" aria-label="Month and agenda">
    <div class="card">
      <div class="section-head"><h2>Week view</h2><span class="muted">Mon – Sun</span></div>
      <div class="grid" style="grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; text-align: center;">
        ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
          .map(
            (d, i) => `<div>
          <div class="muted" style="margin-bottom:4px">${d}</div>
          <div class="card" style="padding:8px 4px;${i === 2 ? 'border-color:var(--accent);' : ''}">
            <div style="font-size:15px;font-weight:500;font-variant-numeric:tabular-nums">${21 + i}</div>
            <div class="muted" style="font-size:10px">${i === 2 ? 'Today' : i === 4 ? '2 events' : '—'}</div>
          </div>
        </div>`,
          )
          .join('\n')}
      </div>
    </div>
    <div class="card">
      <div class="section-head"><h2>Agenda</h2><span class="muted">Wednesday 23</span></div>
      <div class="list">
        <div class="row"><span class="pill">09:30</span><span>Math study session</span></div>
        <div class="row"><span class="pill">13:00</span><span>Review Q4 notes</span></div>
        <div class="row"><span class="pill">18:00</span><span>Drawing practice</span></div>
      </div>
      <a class="btn primary" href="#" onclick="window.sendPrompt && window.sendPrompt('Add a study block to my calendar page for tomorrow morning'); return false;" style="margin-top:12px">Ask the agent to add an event</a>
    </div>
  </section>
</main>`

const LANDING_BODY = `<main class="flowr-page wide">
  <section style="padding: 24px 0 8px;">
    <span class="pill">New</span>
    <h1 style="font-size:38px;line-height:1.1;margin-top:14px;max-width:18ch;">Build something people actually use.</h1>
    <p class="lede" style="font-size:15px;margin-top:12px;">A crisp, responsive landing layout. Replace the copy and tell the agent what the product is.</p>
    <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:20px;">
      <a class="btn primary" href="#" onclick="return false;">Get started</a>
      <a class="btn" href="#" onclick="return false;">See how it works</a>
    </div>
  </section>

  <section class="section grid cols-3" aria-label="Features">
    <div class="card"><h3>Feature</h3><h2 style="margin:4px 0 6px">Fast by default</h2><p class="muted" style="font-size:12.5px;line-height:1.5">Explain the first benefit in one or two short sentences.</p></div>
    <div class="card"><h3>Feature</h3><h2 style="margin:4px 0 6px">Private and local</h2><p class="muted" style="font-size:12.5px;line-height:1.5">Explain the second benefit in one or two short sentences.</p></div>
    <div class="card"><h3>Feature</h3><h2 style="margin:4px 0 6px">Works everywhere</h2><p class="muted" style="font-size:12.5px;line-height:1.5">Explain the third benefit in one or two short sentences.</p></div>
  </section>

  <section class="section card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;">
    <div>
      <h2>Ready when you are</h2>
      <p class="lede" style="margin-top:4px;">Say what this page is for and the agent will rewrite it to match.</p>
    </div>
    <a class="btn primary" href="#" onclick="window.sendPrompt && window.sendPrompt('Rewrite this landing page for the product I describe next'); return false;">Customize with agent</a>
  </section>
</main>`

const STUDY_BODY = `<main class="flowr-page">
  <header class="head">
    <div>
      <h1>Study page</h1>
      <p class="lede">Read top to bottom, tick what you finish, ask the agent to add sources or exercises.</p>
    </div>
    <span class="pill" id="study-progress">0 of 4 done</span>
  </header>

  <section class="section grid cols-2" aria-label="Study plan">
    <div class="card">
      <h2>1 · Core idea</h2>
      <p class="muted" style="margin-top:8px;font-size:12.5px;line-height:1.6">Write the one-paragraph idea that this page is about. Keep it short and concrete — the rest of the page explains it.</p>
    </div>
    <div class="card">
      <h2>2 · Key terms</h2>
      <ul style="margin:10px 0 0;padding-left:18px;color:var(--text-secondary);font-size:13px;line-height:1.8">
        <li>First term — one line definition</li>
        <li>Second term — one line definition</li>
        <li>Third term — one line definition</li>
      </ul>
    </div>
  </section>

  <section class="section card" aria-label="Checklist">
    <div class="section-head"><h2>Today's plan</h2><span class="muted">tap to tick</span></div>
    <div class="list" id="study-list">
      ${['Read the core idea', 'Write key terms from memory', 'Do 3 practice questions', 'Review mistakes']
        .map(
          (t, i) => `<label class="row" style="cursor:pointer">
        <input type="checkbox" data-study="s${i}" style="accent-color:var(--accent);width:15px;height:15px"/>
        <span>${t}</span>
      </label>`,
        )
        .join('\n')}
    </div>
    <p class="muted" id="study-hint" style="margin-top:10px">Progress is saved in this page's storage.</p>
  </section>

  <section class="section card" aria-label="Next step">
    <h2>Next step</h2>
    <p class="lede" style="margin-top:6px;">Ask the agent: “add a worked example and 5 quiz questions to this page”.</p>
  </section>
</main>
<script>
(function(){
  var KEY = 'study-plan-v1';
  var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-study]'));
  var label = document.getElementById('study-progress');
  function render(){
    var done = boxes.filter(function(b){ return b.checked; }).length;
    if (label) label.textContent = done + ' of ' + boxes.length + ' done';
  }
  if (window.page && window.page.storage) {
    window.page.storage.get(KEY).then(function(state){
      if (state && typeof state === 'object') {
        boxes.forEach(function(b){ if (state[b.dataset.study]) b.checked = true; });
      }
      render();
    }).catch(function(){});
  }
  boxes.forEach(function(box){
    box.addEventListener('change', function(){
      render();
      var state = {};
      boxes.forEach(function(b){ if (b.checked) state[b.dataset.study] = true; });
      if (window.page && window.page.storage) window.page.storage.set(KEY, state).catch(function(){});
    });
  });
  render();
})();
</script>`

export interface PagePreset {
  id: 'dashboard' | 'calendar' | 'landing' | 'study' | 'blank'
  label: string
  description: string
  title: string
  code: string
}

export const PAGE_PRESETS: PagePreset[] = [
  { id: 'dashboard', label: 'Dashboard', description: 'KPIs, activity chart and an agenda', title: 'Dashboard', code: doc({ title: 'Dashboard', template: 'dashboard', body: DASHBOARD_BODY }) },
  { id: 'calendar', label: 'Calendar', description: 'Week view and upcoming events', title: 'Calendar', code: doc({ title: 'Calendar', template: 'calendar', body: CALENDAR_BODY }) },
  { id: 'landing', label: 'Landing page', description: 'Hero, three features and a call to action', title: 'Landing Page', code: doc({ title: 'Landing Page', template: 'landing', body: LANDING_BODY, wide: true }) },
  { id: 'study', label: 'Study page', description: 'Readable notes with a saved checklist', title: 'Study Page', code: doc({ title: 'Study Page', template: 'study', body: STUDY_BODY }) },
  { id: 'blank', label: 'Blank', description: 'Start from an empty canvas', title: 'Untitled Interactive', code: blankPageHtml() },
]
