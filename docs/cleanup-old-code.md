# Cleanup — retire old sidebar AI, FolderView, workspace dashboards

Status: in progress (another session is actively editing HeaderBar/store/chatTabsStore — coordinate before touching those files).

## Done
- `src/components/folder/FolderView.tsx` — deleted; `EntityPageRenderer` no longer maps `folder` → falls to default.
- `src/components/workspace/SpacePage.tsx` — deleted (workspace dashboard); `EntityPageRenderer` no longer maps `workspace` → falls to default.

## Remaining
1. Old right-side AI chat sidebar:
   - delete `src/components/assistant/AIAssistant.tsx`
   - `src/components/layout/Shell.tsx`: remove `AIAssistant` import/render, the AI right-panel slot, `isAIAssistantOpen/isAIAssistantExtended` flags, `toggleAIAssistant`; TaskInspectorPanel shares the right-panel width/resize handle (`aiSidebarWidth`) — keep the panel + resize, rename width state later.
   - store cleanup (`src/data/store.ts` + `store.types.ts`, AFTER the tab-order work commits): drop `isAIAssistantOpen`, `isAIAssistantExtended`, `setAIAssistantOpen`, `toggleAIAssistant`; `aiSidebarWidth/setAiSidebarWidth` if no longer needed by TaskInspectorPanel.
   - `src/components/assistant/components/*` mostly shared (AIAvatar, ChatMessage used by chat/memory/onboarding) — keep; check `ModelStatusIndicator.tsx`, `hooks/useWordReveal`, `utils/deferIncompleteBlock`, unused subcomponents (`ChatAudioPlayer`, `ChatImage`, `ChatInputEditable`, `ChatSkeleton`, `StarIcon`) for zero-reference before deleting.
   - API under `src/app/api/ai/...`: keep chat endpoints used by the new chat (`/api/ai/chat`, `/api/ai/chat/inbox`, compress); verify `/api/ai/chat/variant`, `/api/ai/chat/transcribe` usage before removing.
2. `src/components/workspace/widgets/*` + `src/components/bento/registry.tsx`: workspace widgets still power the Home Dashboard (`Dashboard.tsx` uses registry/widgets) — keep; only workspace *dashboard page* (SpacePage) is retired. Remove any widget only used by SpacePage (check FoldersWidget/RecentWidget usage in registry).
3. Follow-up renames: entity type `workspace` → top-level folder + "Project" badge for folders with tasks; drop remaining `workspace` dashboard strings/context menu entries.
