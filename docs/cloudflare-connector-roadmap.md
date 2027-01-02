# Cloudflare connector — roadmap

Why: Cloudflare is a bundle of free services behind one account. Flowr has one account-level **Cloudflare** connector (Plugins → Connectors) so several features can share the same connection instead of each adding its own credentials form.

## Status (built)

- **Connector** — kind `cloudflare` in `.flowr/connectors.json`; the API token stays in `.flowr/.env` (`CLOUDFLARE_API_TOKEN`), account id/name + Pages project name live on the connector record. Actions: `add_cloudflare`, `update_cloudflare`, `test_cloudflare`, `remove_connector`. Setup popup: token (+ account id auto-detected from the token when it sees one account), Pages project, Test connection, Remove, 3-step how-to.
- **Share links (Cloudflare Pages)** — `Share link…` on an interactive page publishes a standalone HTML copy to `https://<project>.pages.dev/<title-slug>/`, root index at `https://<project>.pages.dev/`, footer with *Open in Flowr* (`flowr://import?url=…`) and *Download Flowr*. Code in `src/lib/share/` (`publish.ts`, `cloudflare.ts`, `store.ts`, `deepLink.ts`).

## Ground rules for anything added on top

1. **One feature at a time, when it is actually needed.** The connector is capability-based; adding a feature must not redesign the connector.
2. **Opt-in token permissions.** Each feature lists the Cloudflare permission it needs in its popup row, and the connector asks for it only when the feature is enabled — never request all permissions up front.
3. **Secrets only in `.flowr/.env`.** Non-secret settings (account id, project name, enabled capabilities) go on the connector record. Never return the token from the API (masked last4 only).
4. **No new settings page, and respect the split.** Cloudflare *account* features live in the Cloudflare connector popup (or in the surface they belong to, e.g. Share link dialog, Memory → Routines). Cloudflare *models* (Workers AI) live in Settings → Providers → Cloud models and reuse the connector's token instead of asking for it again.
5. **Free tier only** unless the owner approves a paid feature. Verify limits against Cloudflare docs before naming numbers in UI copy.
6. **Tests use a mock fetch** (`deps.apiBase` / stubbed `globalThis.fetch`, or `FLOWR_CLOUDFLARE_API_BASE` for a local mock server). A capability ships with route-level tests plus one live pass in the browser against the QA vault.

## Next step (no code)

Validate real sharing with a real token: create a Cloudflare API token (**Account · Cloudflare Pages · Edit**), connect it in Plugins → Connectors → Cloudflare, publish one page, open the link in a browser without Flowr. Everything below should wait until that has been used at least once — its feedback decides the order.

## Candidate capabilities (priority order, re-rank after real use)

### 1. Cloud state for shared pages — Worker + KV

- **Problem it solves:** today a shared page keeps its state (ticks, answers) in the recipient's browser only. Cloud state makes the data follow the link across devices, and lets the owner see/own it.
- **Shape:** on first publish of a page, deploy (or reuse) one small Flowr Worker script per account + a KV namespace; the share HTML's storage bridge talks to `window.page.storage` backed by a `fetch` to `<project>.pages.dev/api/state/<slug>` instead of localStorage. Keep localStorage as offline fallback.
- **Needs:** token permission *Account · Workers Scripts · Edit* + *Account · Workers KV Storage · Edit*; Worker cron/route for the API; the share HTML sandbox CSP must allow that origin (`connect-src https://<project>.pages.dev`).
- **Free limits:** Workers 100,000 requests/day, 10 ms CPU; KV 100,000 reads/day, 1,000 writes/day.
- **Effort:** medium-high (Worker code, KV provisioning, publish pipeline change, per-page data reset/copy semantics).
- **Open questions:** is state shared between all viewers or per-recipient copy? (default: per-recipient copy keyed by a random id in the URL fragment); who can reset it; what happens to state when a page is unshared.

### 2. Deploy a Worker / cloud routine — Workers + Cron Triggers

- **Problem it solves:** agent-written tasks that run in the cloud when the PC is off (daily fetch → Telegram, webhook receiver, small API). Pairs with Memory → Routines.
- **Shape:** connector action "deploy script" (name + JS source + optional cron), surfaced as a routine action type (e.g. `worker_deploy`) or a dedicated agent tool. Keep scripts owned by Flowr under a `flowr-` name prefix; list/delete them from the connector popup.
- **Needs:** *Account · Workers Scripts · Edit*; cron triggers via the same script API.
- **Free limits:** 100,000 requests/day, 10 ms CPU per invocation, cron counts as invocations.
- **Effort:** medium-high (routing routines to Workers, script lifecycle UI, logs/status display).
- **Open questions:** how routine results get back (Telegram message? poll from Flowr when online?).

### 3. Workers AI — a model provider, NOT a connector feature (owner decision)

- **Decision:** models belong in Settings → Providers, not in the connector. Workers AI is one more entry under **Cloud models** next to OpenRouter and Gemini (`ProvidersPage.tsx`); the connector stays about *account features* (share, Workers, storage, email).
- **Credential reuse (don't ask twice):** Workers AI runs on the same Cloudflare account token. The provider card reuses the connector when it is connected ("Using your Cloudflare connection"); if Cloudflare is not connected yet, the card offers the same token + account fields (or a link to Plugins → Connectors) — same token in `.flowr/.env`, no second copy.
- **Shape:** provider card "Workers AI" → models fetched from `GET /accounts/{id}/ai/models/search`, chat via the OpenAI-compatible endpoint `/accounts/{id}/ai/v1/chat/completions`; image generation / Whisper transcription later, same provider.
- **Needs:** token permission *Account · Workers AI · Read* (plus *Edit* only if we ever write to AI resources).
- **Free limits:** 10,000 neurons/day — too small for a main chat model; label it clearly in the card.
- **Effort:** medium.
- **Open questions:** worth it before a local-provider gap exists? (probably wait.)

### 4. R2 — object storage

- **Shape:** vault asset backup or hosting large share assets (shared HTML is ~800 KB mostly inlined fonts — could move fonts to R2 and shrink pages).
- **Free limits:** 10 GB-month, 1M Class A + 10M Class B ops/month, free egress.
- **Effort:** medium; only worth it once share pages or backups get big.

### 5. Email channel — Email Routing → Email Worker

- **Agent inbox** (`agent@domain`) answering emails like Telegram. Needs a domain on Cloudflare. Free product.
- **Effort:** high (inbound parsing, threading, allow-list, reply sending).

### 6. Access — private share links

- Email-code gate on shared pages so only listed people can open them (Zero Trust Free, needs a domain).
- **Effort:** medium-high; only when public links become a concern.

## Parked / do not build on

- **Vectorize, Queues** — Workers Paid features; avoid.
- **Custom domains for share links** — needs the owner to buy/hold a domain; the project name (`<project>.pages.dev`) is the free lever. Revisit only on request.
- **A generic Cloudflare API console / "run any API call" tool** — not a product feature; would turn the connector into an unbounded key ring.

## Verification recipe for a new capability

1. Route-level tests with a mocked Cloudflare fetch (happy path, bad token/permission, missing config).
2. `npx tsc -p tsconfig.json --noEmit` and `npx vitest run src/lib/share src/app/api/connectors …`.
3. Live pass on `:3200` against `/Users/mktsoy/Flowr-QA-Harness`: popup state, action result, and the feature surface (Share dialog / Routines / model picker). Clean the QA vault afterwards (remove connector, clear `CLOUDFLARE_API_TOKEN`).
4. Update `flowr-connectors-runtime/references/cloudflare-connector.md` and the relevant feature skill.
