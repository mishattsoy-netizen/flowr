# S8 smoke test — design agent (2026-12-27)

Environment: dev server `http://127.0.0.1:3000`, vault `C:\Users\misha\Flowr`, plan `docs/s8-design-agent-plan.md`.
Commits: S8.1 `e3384c9`, S8.2 `89dd093`, S8.3 `7c21c65` (+ this report).

## What was exercised

| Area | How | Result |
|---|---|---|
| SVG/PNG/PDF board renderer | Unit tests (`renderPageSvg.test.ts`, 10 cases) + live export of QA Canvas 2 and the new smoke boards with real Edge/Chrome | ✅ `assets/exports/qa-canvas-2-page-1.{svg,png,pdf}`; poster exported 1080×1350 exact; vision-checked |
| Agent tools building a board (no LLM in the loop) | Vitest harness on the real QA vault calling the registered tools: `create_design_page` → `add_shapes` ×2 → `edit_design_pages add` → `connect_shapes` ×2 → `read_design_page` → `export_design_page` | ✅ created **"S8 Smoke Poster"** `c_f25c18d9` (`notes/s8-smoke-poster.flowr.json`): Page 1 = 1080×1350 poster (frame, bg, accent bar, 2 text blocks, star, card with bound label, dot); Flow page = Brief → Approve? (diamond) → Build with 2 elbow arrows + labels |
| Export quality (vision) | Inspected PNGs | Poster: readable hierarchy, dark label on light card, no clipping; **frame dashed guide is not exported anymore** (frame = artboard, exact size). Flow: rounded rects + amber diamond with dark label, elbow arrows with arrowheads, 'start'/'go' chips legible |
| App renders agent-written files | Opened "S8 Smoke Poster" in the browser: Layers lists the poster objects (9) and Flow objects (5 rows/2 arrows); Pages menu switches Page 1 ↔ Flow; save dot `saved`; no console errors | ✅ |
| Live sync: agent write reaches the open board | With the board open and clean, ran `add_shapes` (pill "LIVE FROM AGENT") from the harness against the same vault | ✅ board refreshed by itself (blocks 9 → 11, Layers "Pill" on top), no reload, `saved`, no notice |
| Dirty-guard + notice | Unit test in `vaultSync.hydrateCanvas.test.ts`: dirty engine keeps local edits + fires `flowr:canvas-remote-dirty`; clean engine rehydrates. Notice UI has a **Reload board** button (`reloadCanvasFromVault`, unit-tested) | ✅ (UI notice not triggered live because the board was clean during the SSE test) |
| Ask AI pill | Clicked "Ask AI about this board" on the open design page | ✅ switches to Chat with composer focused; the send-time view falls back to the canvas (unit-tested in `askContext.test.ts`) |
| Skill + prompt | `skills/design-pages/SKILL.md` installed into the vault by the bundled library; passes `checkSkillStructure`; `design-workflow` router row + prompt rule active when `add_shapes` is registered | ✅ |
| Full test/type sweep | `npx tsc --noEmit` + vitest (canvas, geometry, agent, skills, vaultSync, formats, routes) | ✅ see commit message |

## Not done / limits

- **No live LLM turn**: the app reports *"No model is selected"* (vault `flowr.yaml`: `provider: ollama`, `model: ""`; Ollama not running; no provider keys in env/config). The agent loop itself is covered by the existing suite (`chatRoute.test` now expects 88 offered tools) and the tools were driven directly; a real prompt ("make me a poster…") needs a model picked in the app first.
- Export text widths are estimated (char-width factors), not DOM-measured — line breaks can differ by a few px.
- No concurrent-edit merge: dirty engine → user sees the notice and reloads.
- Media blocks export as a placeholder (no asset embedding yet).

## Artifacts kept

- Vault: `notes/s8-smoke-poster.flowr.json`, exports in `assets/exports/` (`qa-canvas-2-page-1.*`, `s8-smoke-poster-page-1.png`, `s8-smoke-flow.png`).
- Repo screenshots: `docs/qa/canvas-2026-12-27/screenshots/s8-poster-export.png`, `s8-flow-export.png`, `s8-board-export.png`, `s8-askai-chat.png`.
