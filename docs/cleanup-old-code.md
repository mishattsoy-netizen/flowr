# Cleanup — retire old sidebar AI, FolderView, workspace dashboards

Status: in progress (another session is actively editing HeaderBar/store/chatTabsStore — coordinate before touching those files).

## Done
- `AIAssistant.tsx` deleted; `Shell.tsx` no longer mounts the old right-side AI chat panel (AI backdrop, AI content wrapper and floating "Open Flowr AI" button removed; TaskInspectorPanel + shared right-panel width/resize kept).
- `src/components/folder/FolderView.tsx` — deleted; `EntityPageRenderer` no longer maps `folder` → falls to default.
- `src/components/workspace/SpacePage.tsx` — deleted (workspace dashboard); `EntityPageRenderer` no longer maps `workspace` → falls to default.

## Remaining
1. Old right-side AI chat sidebar:
   - (Shell + AIAssistant removal done)
   - store cleanup (`src/data/store.ts` + `store.types.ts`, AFTER the tab-order work commits): drop `isAIAssistantOpen`, `isAIAssistantExtended`, `setAIAssistantOpen`, `toggleAIAssistant`; `aiSidebarWidth/setAiSidebarWidth` if no longer needed by TaskInspectorPanel.
   - `src/components/assistant/components/*` mostly shared (AIAvatar, ChatMessage used by chat/memory/onboarding) — keep; check `ModelStatusIndicator.tsx`, `hooks/useWordReveal`, `utils/deferIncompleteBlock`, unused subcomponents (`ChatAudioPlayer`, `ChatImage`, `ChatInputEditable`, `ChatSkeleton`, `StarIcon`) for zero-reference before deleting.
   - API under `src/app/api/ai/...`: keep chat endpoints used by the new chat (`/api/ai/chat`, `/api/ai/chat/inbox`, compress); verify `/api/ai/chat/variant`, `/api/ai/chat/transcribe` usage before removing.
2. `src/components/workspace/widgets/*` + `src/components/bento/registry.tsx`: workspace widgets still power the Home Dashboard (`Dashboard.tsx` uses registry/widgets) — keep; only workspace *dashboard page* (SpacePage) is retired. Remove any widget only used by SpacePage (check FoldersWidget/RecentWidget usage in registry).
3. Follow-up renames: entity type `workspace` → top-level folder + "Project" badge for folders with tasks; drop remaining `workspace` dashboard strings/context menu entries.
