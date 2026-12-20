# Attachments & rich input — scope

> Status: **backlog / scope** (2026-12-21). Planned as **Slice 5e** in `docs/plan-v0.1.md`, after 5c (Memory) and 5d (Reliability), before Slice 6.
> Goal: chat input stops being text-only — paste, drop or upload files; large text pastes become attachments; files reach the model only in a form the selected model actually supports, with clear warnings instead of silent failures.

## Today (why this is needed)

`ChatPage` has a minimal text-only attachment path: the `+` menu reads `File.text()`, truncates to `MAX_ATTACHMENT_CHARS`, and inlines the content into the prompt as `[Attached file: name]`. There is no clipboard/paste handler, no drag-and-drop, no image or binary support, no persistence (attachments disappear after sending), no model-capability checking, and `AgentTurn.images` is defined but no model adapter sends images yet.

## Required behaviour

### 1. Input paths
- **Ctrl/Cmd+V in the composer:** clipboard images/files become attachments (screenshot paste = image attachment). Multiple files pasted together supported.
- **Drag & drop** onto the composer/message area: files dropped become attachments; while dragging show a drop overlay.
- **`+` → Upload file(s):** native multi-file picker (any file type; validation happens after pick).
- **Large pasted text** (threshold e.g. > 3,000 chars or > 60 lines): automatically becomes a **Text attachment** card ("Pasted text · 12.4k chars") instead of flooding the textarea; small text still inserts inline. A short notice says it became an attachment; user can expand/preview/remove it. Same rule for pasted CSV/table-like chunks (keep as text attachment). Searchbar/normal single-line inputs should not swallow giant pastes (truncate or ignore) — the composer is the target for large text attachments.
- Max N attachments per message (default 8); size/count validation messages appear immediately on the attachment chip, not after sending.

### 2. Storage & persistence
- Vault-owned files for persisted chats: `assets/chat/<sha256-16>.<ext>` (content-addressed, dedupe identical files); temp chats use `.flowr/cache/attachments/tmp/<id>.<ext>` cleaned on temp-chat end / startup.
- Server sniffs MIME by content (not extension), sanitizes names, rejects executables (`.exe/.bat/.cmd/.ps1/.msi/...`) and unsupported binary archives (attach only as stored file if explicitly allowed; never executed).
- Limits: per-file size (default 25 MB, provider-aware cap), total per message (e.g. 50 MB), extracted-text caps. Oversized files get a clear error and are not added.
- Chat transcript persists attachment metadata (`id, kind, name, mime, size, path, width/height?, extracted preview?`) so user bubbles reload with attachment cards after refresh/git sync. Large extracted text stays cached (`.flowr/cache/attachments/...`) and is referenced, not duplicated into the markdown transcript. Orphaned assets cleaned when a message/chat is deleted; temp attachments never git-tracked.
- Existing text-inline sending becomes a proper attachment pipeline; old chats with `[Attached file: …]` text still render as before.

### 3. File kinds → what the model gets
| Kind | Handling | Model receives |
|---|---|---|
| Images (png/jpg/webp/gif; SVG treated as text/sanitized) | Stored + thumbnail; native vision when supported | Multimodal image part (data URL / inlineData) |
| PDF | Server text extraction (page limit + char cap; scanned PDFs without text → notice) | Extracted text block + note "truncated, file path …" (native PDF only where a provider explicitly supports it later) |
| Text/code/markdown/CSV/JSON/logs | Read as UTF-8, head/tail truncation with marker | Text block capped by budget + path reference |
| Audio | Stored; no transcription in this slice (local/cloud STT is a separate item) | Unsupported notice unless a future audio-capable model/provider |
| Video | Stored + metadata; native only where provider/model accepts video (e.g. Gemini) | Video part where supported, otherwise warning + block send unless removed/switched |
| Office docs (docx/xlsx/pptx) | **P1**: extraction needs new deps (mammoth/xlsx etc., owner approval per dependency policy); in P0 shown as unsupported with a clear notice | Extracted text when P1 lands |
| Other binary | Metadata only (size/type); not sent to model | Unsupported notice / reference only |

- **Extraction caps:** per attachment text preview default ~15k chars (head+tail 75/25 like web_extract) and total attachments text counted against the context budget; truncated marker tells the model the full cached file path. Later an attachment read tool can page deeper; not required in v1.
- Temp/extracted errors: one bad attachment never blocks the message — mark that chip "Couldn't read: reason" and let the user remove or send the rest.

### 4. Model capability handling (the important part)
- New server model-capability registry (`supportsVision`, `supportsVideo`, `maxImageCount`, `maxImageBytes`, provider-side limits) with caching:
  - OpenRouter: `/api/v1/models` `architecture.input_modalities` (image/video/text).
  - Gemini: vision yes; video/PDF native where API supports (documented caps).
  - Ollama: `/api/show` capabilities (`vision` etc.).
  - LM Studio: `/api/v0/models` metadata where present; treat unknown as no-vision.
- **No silent degradation:** the composer checks every attachment against the current model's capabilities and shows a per-chip state: "Image → sent as image", "PDF → text extracted", "Video — not supported by <model>". If any attachment is unsupported (e.g. image on a text-only model), the Send button is disabled with the reason and one-click actions: **Remove**, **Switch to a vision model** (picker of configured capable models) — never send a binary as garbled text and never drop it silently.
- If the user changes model while attachments exist, chip states + Send validity update immediately.
- `AgentTurn` / `ModelRequest` gets a typed `attachments`/content-parts contract; adapters map to provider formats:
  - openaiCompat / LM Studio: user content array with `image_url` data URLs (only when capability allows).
  - Ollama: `images` base64 array where the model reports vision.
  - Gemini: `inlineData` parts (image; video/PDF only when capability allows).
  - Every adapter has tests with fixture files; token estimation accounts for image tokens (configurable default per image) and extracted text.
- Tool loops/history keep attachment references lightweight (never re-send giant base64 in every hop/transcript; reattach only on the next fresh request as needed).

### 5. Rendering & chat UX
- Composer attachment row: chips with kind icon/thumbnail, name, size, status/error, remove button; image thumbnails small; click opens preview.
- User bubbles after sending: attachment cards/thumbnails above/below the message text; click image/video/PDF opens the existing `MediaViewerModal` (or browser preview); hover actions Copy/Reply still work.
- Reload restores attachments from transcript metadata + vault assets (persisted chats) and from session state (temp chats).
- Paste threshold notice, unsupported-file warnings and size errors use the same quiet notice/popup design language (no raw exceptions).
- Sending with only attachments and empty text is allowed (model gets "see attached files" context hint if needed).

## Non-goals for v1
Cloud STT/audio transcription, video frame extraction/transcription, OCR for scanned PDFs, archives (zip) extraction, arbitrary file system access from composer (use `run_command`), image generation, native PDF/video for providers that don't advertise support.

## Verification scenarios
- Ctrl+V a screenshot in Electron → image chip → send to a vision model (OpenRouter/Gemini) → model describes image; with a text-only local model Send is blocked with "Switch to a vision model" and nothing garbled is sent.
- Paste 10k chars of text → Text attachment card, textarea stays clean → sent as extracted text block; reload chat → attachment still there.
- Upload a text-based PDF → extracted text reaches model with truncation note; scanned PDF → readable notice.
- Attach a video: Gemini accepts it; local model shows unsupported warning + block; removing it enables Send.
- Two images + one text file exceed model image limit → clear error before send.
- Quit/reopen a persisted chat → thumbnails/files reload from vault; temp chat attachments cleaned.
- Large file > limit → rejected chip immediately, other attachments still sendable.

## Plan tasks (see `docs/plan-v0.1.md` Slice 5e)
5e.1 attachment store + metadata + API; 5e.2 extraction pipeline; 5e.3 model capability registry; 5e.4 multimodal model adapters + token estimate; 5e.5 composer paste/drop/upload UX with capability gating; 5e.6 transcript persistence, bubble rendering + live verification.
