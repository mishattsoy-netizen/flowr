# Cleanup — retire old sidebar AI, FolderView, workspace dashboards

Status: in progress (another session is actively editing HeaderBar/store/chatTabsStore — coordinate before touching those files).

## Done
- Store cleanup: removed `isAIAssistantOpen`, `isAIAssistantExtended`, `setIsAIAssistantExtended`, `toggleAIAssistant`, `toggleAIAssistantExtended`, `setAIAssistantOpen`, `aiWasOpenBeforeTaskPanel`, `aiSidebarWidth`/`setAiSidebarWidth`; `openTaskPanel`/`closeTaskPanel` no longer juggle AI-panel flags; Shell right-panel width now uses `taskPanelWidth`/`setTaskPanelWidth`.
- `AIAssistant.tsx` deleted; `Shell.tsx` no longer mounts the old right-side AI chat panel (AI backdrop, AI content wrapper and floating "Open Flowr AI" button removed; TaskInspectorPanel + shared right-panel width/resize kept).
- `src/components/folder/FolderView.tsx` — deleted; `EntityPageRenderer` no longer maps `folder` → falls to default.
- `src/components/workspace/SpacePage.tsx` — deleted (workspace dashboard); `EntityPageRenderer` no longer maps `workspace` → falls to default.

## Remaining
1. Old right-side AI chat sidebar:
   - (Shell + AIAssistant removal done)
   - (store cleanup done)
   - `src/components/assistant/components/*` mostly shared (AIAvatar, ChatMessage used by chat/memory/onboarding) — keep; check `ModelStatusIndicator.tsx`, `hooks/useWordReveal`, `utils/deferIncompleteBlock`, unused subcomponents (`ChatAudioPlayer`, `ChatImage`, `ChatInputEditable`, `ChatSkeleton`, `StarIcon`) for zero-reference before deleting.
   - API under `src/app/api/ai/...`: keep chat endpoints used by the new chat (`/api/ai/chat`, `/api/ai/chat/inbox`, compress); verify `/api/ai/chat/variant`, `/api/ai/chat/transcribe` usage before removing.
2. `src/components/workspace/widgets/*` + `src/components/bento/registry.tsx`: workspace widgets still power the Home Dashboard (`Dashboard.tsx` uses registry/widgets) — keep; only workspace *dashboard page* (SpacePage) is retired. Remove any widget only used by SpacePage (check FoldersWidget/RecentWidget usage in registry).
3. Follow-up renames: entity type `workspace` → top-level folder + "Project" badge for folders with tasks; drop remaining `workspace` dashboard strings/context menu entries.

4. Naming audit before renaming workspace → Folders/Projects: the user renamed concepts several times (spaces / workspaces / vaults). Verify there is no overlap or collision between:
   - `vaults` (the vault system: vault path, vault picker, `.flowr/.env`, `vaultClient`, `useStore` vault fields, `VaultDialog`, vault switching) vs `spaces` / `spaceId` / `activeSpaceId` (the sidebar-space concept that used to be called workspaces) vs entity type `workspace` (top-level folder/project containers) vs `Workspace` strings in widgets/registry/SpacePage leftovers.
   - Grep for `vault`, `space`, `spaceId`, `activeSpaceId`, `spaces`, `workspace`, `entityId` in store.ts/store.types.ts, Sidebar.tsx, ContextMenu.tsx, tracker (tasks), dashboard widgets, EntityPageRenderer, and any remaining `SpacePage`/`FolderView` references. Document which is which in docs/DECISIONS.md before renaming, and make sure labels in UI (sidebar section, dialogs, task fields, project badge) never say "vault" for a workspace/space or vice versa.

## Rename hazard discovered (2026-12-25)
`workspace` and `folder` are BOTH live entity types: `vaultMappers.ts:51` maps each top-level vault directory to `type: 'workspace'`, while nested directories / in-vault folders are `type: 'folder'` (`vaultMappers.ts:90` treats both as folder-ish; `schemas.ts:61` schema type enum includes `'workspace'` but not `'folder'` for the memory/section entity record). So renaming `workspace` → `folder` is NOT a blind string replace: it must
1. unify the two types (single `folder` type; top-level vs nested derived from `parentId` / vault root),
2. update `vaultMappers.toEntity` + path helpers (`vaultPathForEntity`, `desiredPathForEntity`), `vaultSync.ts`, `schemas.ts` zod enum (add `folder`, accept legacy `workspace` on read and normalize to `folder`),
3. migrate persisted vault JSON entities with `type: 'workspace'` → `'folder'` on load,
4. then run the 165-site `'workspace'` replace across 56 files (incl. 6 test files, brain, memory, task context menu, agent tools), and only after that add the Project badge/flag.
Digest: 165 occurrences in 56 files at time of audit; wait until `schemas.ts` is committed (it was WIP by the other session) and use a fresh context window for this pass.
