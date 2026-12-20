/** Shared HTML fixtures for the web tool tests. */

export const DDG_HTML = `<!DOCTYPE html><html><body>
<div class="result results_links">
  <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Falpha&amp;rut=abc">Alpha Article</a></h2>
  <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Falpha">First snippet about alpha <b>stuff</b>.</a>
</div>
<div class="result results_links">
  <h2 class="result__title"><a rel="nofollow" class="result__a" href="https://direct.example.org/beta">Beta Page</a></h2>
  <div class="result__snippet">Second snippet here.</div>
</div>
<div class="result">
  <h2><a class="result__a" href="https://duckduckgo.com/settings">Settings</a></h2>
</div>
</body></html>`

export const DDG_LITE_HTML = `<!DOCTYPE html><html><body><table>
<tr><td><a rel="nofollow" href="https://lite.example.com/gamma" class="result-link">Gamma Result</a></td></tr>
<tr><td class="result-snippet">Gamma snippet text.</td></tr>
</table></body></html>`

export const EMPTY_HTML = `<!DOCTYPE html><html><body><p>nothing</p></body></html>`

export const ARTICLE_HTML = `<!DOCTYPE html>
<html><head><title>Deep Work and Focus — Example Blog</title></head>
<body>
<header><nav><a href="/">Home</a> <a href="/login">Login</a> <a href="/about">About</a></nav></header>
<main><article>
<h1>Deep Work and Focus</h1>
<p>Deep work is the ability to focus without distraction on a cognitively demanding task. It is a skill that allows you to quickly master complicated information and produce better results in less time. Deep work will make you better at what you do and provide the sense of true fulfilment that comes from craftsmanship.</p>
<p>Shallow work, by contrast, is noncognitively demanding, logistical-style tasks, often performed while distracted. These efforts tend not to create much new value in the world and are easy to replicate. Spending too much time on shallow work erodes your ability to concentrate on the hard things that actually matter.</p>
<h2>Why it matters</h2>
<p>The ability to concentrate is a meta-skill that improves everything else you do. If you cannot focus for long stretches, you will struggle to learn hard subjects, write substantial pieces of work, or build anything that requires sustained thought. Attention is the bottleneck of quality, so protecting it is not a luxury but a practical necessity.</p>
<ul><li>Plan the session before you start and write down the single outcome you want.</li><li>Remove the phone from the room and close every extra tab.</li></ul>
<p>Read more at <a href="https://example.com/ref">the original study</a> for the full argument and the data behind these claims.</p>
</article></main>
<footer><p>Copyright Example Blog 2026. Privacy policy. Unsubscribe here.</p></footer>
</body></html>`

export const JS_ONLY_HTML = `<!DOCTYPE html>
<html><head><title>Loading…</title><meta name="description" content="App shell"></head>
<body><div id="root"></div><script src="/app.js"></script><script>window.__DATA__ = {};</script></body></html>`

/** Long multi-line plain text (line = "Line N: xxxx…"). */
export function longText(lines = 400): string {
  const out: string[] = []
  for (let i = 1; i <= lines; i++) out.push(`Line ${String(i).padStart(3, '0')}: ${'x'.repeat(60)}`)
  return out.join('\n')
}

/** A fake fetch that serves from a routing table and records every request. */
export interface FetchCall {
  url: string
  init: RequestInit | undefined
}

export type FakeRoute = (url: string, init?: RequestInit) => Response | Promise<Response>

export function makeFetch(router: FakeRoute): { fetchImpl: (input: string | URL | Request, init?: RequestInit) => Promise<Response>; calls: FetchCall[] } {
  const calls: FetchCall[] = []
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, init })
    return router(url, init)
  }
  return { fetchImpl, calls }
}

export function htmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } })
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
}
