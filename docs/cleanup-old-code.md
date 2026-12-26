# Cleanup — retire old sidebar AI, FolderView, workspace dashboards

Status: in progress (another session is actively editing HeaderBar/store/chatTabsStore — coordinate before touching those files).

## Done
- Store cleanup: removed `isAIAssistantOpen`, `isAIAssistantExtended`, `setIsAIAssistantExtended`, `toggleAIAssistant`, `toggleAIAssistantExtended`, `setAIAssistantOpen`, `aiWasOpenBeforeTaskPanel`, `aiSidebarWidth`/`setAiSidebarWidth`; `openTaskPanel`/`closeTaskPanel` no longer juggle AI-panel flags; Shell right-panel width now uses `taskPanelWidth`/`setTaskPanelWidth`.
- `AIAssistant.tsx` deleted; `Shell.tsx` no longer mounts the old right-side AI chat panel (AI backdrop, AI content wrapper and floating "Open Flowr AI" button removed; TaskInspectorPanel + shared right-panel width/resize kept).
- `src/components/folder/FolderView.tsx` — deleted; `EntityPageRenderer` no longer maps `folder` → falls to default.
- `src/components/workspace/SpacePage.tsx` — deleted (workspace dashboard); `EntityPageRenderer` no longer maps `workspace` → falls to default.
- `src/components/assistant/` zero-reference pass: `ChatSkeleton.tsx` deleted (the live skeletons are `src/components/chat/ChatSkeleton.tsx`). Kept because referenced by live code: `AIAvatar`, `ChatMessage` (used by `chat/ChatConversation`, `MentionMenu`), `StatusTyping`, `ChatImage` + `ChatAudioPlayer` + `StarIcon` (imported by `ChatMessage`), `hooks/useWordReveal`, `utils/deferIncompleteBlock` (+ their tests). `ModelStatusIndicator.tsx` and `ChatInputEditable.tsx` do not exist.
- All `/api/ai/chat/*` routes verified live: `variant` ← `chatStore.ts` (reply variants), `transcribe` ← `Composer.tsx` (voice notes), `branch` ← `vaultClient.ts`, `active`/`approval`/`card`/`dismiss-error`/`journal`/`stop` ← `chatStore` / `chatRoute` / approval bridge. Nothing to remove.
- Widgets: all `src/components/workspace/widgets/*` are registered in `bento/registry.tsx` and power the Home Dashboard; `FoldersWidget`/`RecentWidget` are registry entries, not SpacePage-only → nothing to remove.
- Naming audit (vault vs space vs workspace) written to `docs/DECISIONS.md` → "2026-12-25 — Naming audit: vault vs space vs workspace".

- Follow-up rename (done, commit 55d9bd1 + Project badge commit): entity type `workspace` unified into `folder` (top-level = `parentId: null`); brain node type `workspace` → `folder` (legacy vault frontmatter normalized on read); "Project" badge added to sidebar folder rows that have tasks on them or in a subfolder. See DECISIONS.md "2026-12-25 — workspace entity unified into folder".
- Deliberately NOT renamed (see DECISIONS): memory `scope.type` keeps `global | workspace | folder` (values are vault format; `workspace` = top-level folder *name*, `folder` = folder *path* — different matching rules) — only UI labels changed to "Top-level folder" / "Folder path"; task frontmatter `workspace:` field unchanged (vault format); `VaultRefKind` keeps `'workspace'` as a legacy parse alias so old chat transcripts still render pills; space mentions use a new `'space'` pseudo-type (`flowr:space:<id>`; legacy `flowr:workspace:<id>` space links still switch space).

- Space-record fold (done): `Space`/`SpaceType`, `spaces[]`, `activeSpaceId`, `setSpaces`/`setActiveSpaceId`/`createSpace`/`updateSpace`/`deleteSpace`/`deleteAllSpaceData`, `spaceId` on `Entity`/`AppTask`, and the `SpaceSwitcher` / `DeleteSpaceConfirmModal` / `NewSpaceModal` components are gone. "Clear local folder cache" (`DeleteAllDataModal`) now calls `clearLocalCache()` (drops `flowr-storage` + reloads; vault files untouched). The sidebar header shows "Home" with the default folder icon (the per-space icon picker is gone); vault switching stays on the real vault list. Chat session keys keep the `_vault` suffix and shortcuts keep the `vault:` key prefix so existing sessions/shortcuts still resolve.

- Dead store stubs (`upsertEntity`, `upsertTask`, `clearAllDataFromCloud`, `entityToSQLiteRow`, `taskToSQLiteRow`, unused imports/locals) removed; call-wired no-op stubs stay (legacy actions still reference them).
- Naming pass: `findTopFolderRoot`, `folderDescription.ts`/`applyFolderDescription`/`updateFolderDescription`, Sidebar/TreeItem folder locals. Kept on purpose (saved keys / vault format): sidebar section id `'spaces'`, context-menu source `'spaces'` (vault menu), memory `scope.type`, task `workspace:` field, legacy `VaultRefKind`.
- Folder context menu → "Hide in task filters" / "Show in task filters" (root folders; shown by default; persisted in `hiddenTaskFilterFolderIds`). Folder/Project page deferred to v2 (see DECISIONS).
- Live check passed in a real browser against the Flowr-Test vault: Unsorted = notes only, Folders = folders only, Tracker chips default to all folders, hide/show toggle works and survives reload.

- Vocabulary pass: all `space` naming and space/workspace data-field naming removed — sidebar section ids -> `folders`, vault menu source -> `vault`, memory scope `top-folder`/`subfolder`, task frontmatter `folder:` (legacy read-normalized), legacy link kinds `'workspace'`/`'space'` dropped, brain canvas folder naming, tracker/widget names, dead `seedDefaults`/`onboardingSteps`/`handleAddImageToWorkspace` removed. See DECISIONS.md "Vocabulary pass: vault / top folder / subfolder".

## Remaining
- Nothing from this list. Legacy `persist` migrations in `store.ts` still mention `spaces`/`spaceId` on purpose (they transform ancient untyped localStorage payloads; those keys are simply ignored now).

4. Naming audit (vault vs space vs workspace) — **done**, lives in `docs/DECISIONS.md` ("2026-12-25 — Naming audit: vault vs space vs workspace"). It also contains the 3-step rename plan (fix copy → map Space onto workspace entities → workspace → folder) and the rule that no UI label calls a space/project a "Vault".

## Rename hazard discovered (2026-12-25)
`workspace` and `folder` are BOTH live entity types: `vaultMappers.ts:51` maps each top-level vault directory to `type: 'workspace'`, while nested directories / in-vault folders are `type: 'folder'` (`vaultMappers.ts:90` treats both as folder-ish; `schemas.ts:61` schema type enum includes `'workspace'` but not `'folder'` for the memory/section entity record). So renaming `workspace` → `folder` is NOT a blind string replace: it must
1. unify the two types (single `folder` type; top-level vs nested derived from `parentId` / vault root),
2. update `vaultMappers.toEntity` + path helpers (`vaultPathForEntity`, `desiredPathForEntity`), `vaultSync.ts`, `schemas.ts` zod enum (add `folder`, accept legacy `workspace` on read and normalize to `folder`),
3. migrate persisted vault JSON entities with `type: 'workspace'` → `'folder'` on load,
4. then run the 165-site `'workspace'` replace across 56 files (incl. 6 test files, brain, memory, task context menu, agent tools), and only after that add the Project badge/flag.
Digest: 165 occurrences in 56 files at time of audit; wait until `schemas.ts` is committed (it was WIP by the other session) and use a fresh context window for this pass.
