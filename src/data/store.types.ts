// No imports — this is the foundation layer.
// Cloud chat types were removed with lib/chat; local transcript types land in Slice 5.
export interface ChatConversation {
  id: string;
  title: string;
  space_id?: string | null;
  is_favorite?: boolean;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}
export interface ChatMessageRecord {
  id: string;
  conversation_id?: string;
  role: string;
  content: string;
  [key: string]: any;
}

// Life types removed in M1
// Knowledge types removed in M1

/**
 * Directory entities are all `folder`; a top-level folder (parentId === null)
 * is what older code called a "workspace" (e.g. `folder:notes/project`).
 */
export type EntityType = 'folder' | 'note' | 'canvas' | 'page' | 'divider' | 'tag';

export type SidebarSectionId = 'pinned' | 'unsorted' | 'folders';
export type SortMode = 'lastModified' | 'alphabetical' | 'manual';
export type TrackerSortMode = 'manual' | 'automatic' | 'recently_added' | 'priority' | 'alphabetical';

export interface SidebarSectionSettings {
  sortMode: SortMode;
  itemLimit: number;
}



export type SyncMode = 'cloud-only' | 'local-only' | 'full-sync';

export type BlockStyle = 'title' | 'heading' | 'subheading' | 'body' | 'mono';
export type BlockType =
  | 'text'
  | 'checklist'
  | 'bulletList'
  | 'dashedList'
  | 'numberedList'
  | 'quote'
  | 'divider'
  | 'table'
  | 'image'
  | 'video'
  | 'shape'
  | 'section'
  | 'frame'
  | 'link';

/** @deprecated Use 'frame' instead. Migrated on canvas load. */
export type DeprecatedSectionType = 'section';

export type GeoShapeKind =
  | 'rect' | 'ellipse' | 'diamond' | 'pill' | 'triangle' | 'pentagon' | 'hexagon' | 'octagon'
  | 'star' | 'parallelogram' | 'trapezoid' | 'cylinder' | 'document' | 'bubble' | 'cloud'
  | 'heart' | 'block-arrow' | 'x-box' | 'check-box';

export type ShapeKind = GeoShapeKind | 'sticky' | 'line' | 'arrow' | 'freedraw' | 'icon';

export interface ArrowBinding {
  blockId: string;
  focus?: number;
  gap?: number;
  fixedPoint?: [number, number];
  /** When set, the endpoint is locked to the center of this side — immune to ray-casting. */
  side?: 'top' | 'right' | 'bottom' | 'left';
}

export type ArrowheadType = 'none' | 'arrow' | 'triangle' | 'filled-triangle' | 'circle' | 'diamond' | 'reverse-triangle';

export interface ArrowheadStyle {
  type: ArrowheadType;
  size?: number;
}

export type EditMode = 'simple' | 'advanced';

export interface CanvasStyleExt {
  name?: string;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeOpacity?: number;
  strokeWidth?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  cornerRadius?: number;
  /** Sharp (false/undefined) vs round (true) corner preset. When true, the actual radius is
   * derived proportionally from the shape's current size (see getCornerRadius), not stored as
   * a fixed pixel value, so it keeps tracking correctly as the shape is resized. */
  roundCorners?: boolean;
  opacity?: number;
  locked?: boolean;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  aspectRatioLocked?: boolean;
  pivot?: [number, number];
  startArrowhead?: ArrowheadStyle;
  endArrowhead?: ArrowheadStyle;
  editMode?: EditMode;
  pointRadiuses?: number[];
  pathMode?: 'elbow' | 'curved';
  startBinding?: ArrowBinding;
  endBinding?: ArrowBinding;
  /** Design-page polish: soft drop shadow on the shape/text (renderer + export). */
  shadow?: boolean | { x?: number; y?: number; blur?: number; color?: string };
  /** Linear gradient fill (from → to along `angle` degrees, default 135 = top-left → bottom-right). */
  gradient?: { from: string; to: string; angle?: number };
  /** Clickable URL. Shapes: ctrl/cmd-click on the board opens it; SVG/PDF exports emit a real <a>. */
  link?: string;
  /** Stroke-icon name for `shapeKind: 'icon'` blocks (see lib/canvas/icons.ts). */
  icon?: string;
  /** S1 / schema v3 — design-token bindings: the token key in the canvas's design system (e.g. `ink`, `surface`, `rule-10`). The resolved value stays in `fill`/`stroke`/`shadow` so renderers never need the token sheet; the inspector keeps the binding in sync when the system changes. */
  fillToken?: string;
  strokeToken?: string;
  textToken?: string;
  shadowToken?: string;
  /** S1 / schema v3 — typography role bound to the design system (serif display / DM Sans / DM Mono). */
  fontRole?: 'display' | 'sans' | 'mono';
  /** S1 / schema v3 — per-corner radius [top-left, top-right, bottom-right, bottom-left] px. Wins over `cornerRadius` / `roundCorners` when set. */
  cornerRadii?: [number, number, number, number];
  /** S1 / schema v3 — stroke placement. Default (undefined) = centre, as SVG paints it; `inside` keeps hairlines crisp. */
  strokeAlign?: 'center' | 'inside';
}

export interface EditorBlock {
  id: string;
  type: BlockType;
  content: string;
  style?: BlockStyle;
  checked?: boolean;
  children?: EditorBlock[];
  tableData?: string[][];
  /** Per-column alignment from GFM pipe-table separator rows (`:---`, `---:`, `:---:`). */
  tableAlign?: Array<'left' | 'center' | 'right' | null>;
  /** Table border style persisted via the `flowr:table-border` marker. */
  tableBorder?: 'horizontal' | 'none';
  align?: 'left' | 'center' | 'right' | 'justify';
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio' | 'file';
  mediaWidth?: 1 | 2 | 3 | 4;
  mediaCaption?: string;
  /** When an 'image'/'video' block grows into a multi-cell grid (via the "+ Add Media"
   * strip on the right edge), this array holds the per-cell data. Length 2-4. */
  mediaItems?: { mediaUrl?: string; mediaType?: 'image' | 'video'; mediaCaption?: string }[];
  textColor?: string;
  bgColor?: string;
  pinned?: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  canvasId?: string;
  parentId?: string;
  zIndex?: number;
  shapeType?: 'rectangle' | 'ellipse' | 'polygon' | 'star' | 'line' | 'arrow';
  canvasStyle?: {
    fill?: string;
    stroke?: string;
    opacity?: number;
    cornerRadius?: number;
  };
  shapeKind?: ShapeKind;
  points?: [number, number][];
  fontSize?: number;
  textAlign?: 'left' | 'center' | 'right';
  /** Text blocks: 'sans' = app font (default), 'serif' or 'mono' (S5). */
  fontFamily?: 'sans' | 'serif' | 'mono';
  /** Text blocks: fixed-width box — wraps at `width`, grows only taller (S5). */
  fixedWidth?: boolean;
  /** S1 / schema v3: explicit text sizing mode (mirrors `fixedWidth`; new code reads this). */
  resizeMode?: 'auto-width' | 'fixed-width' | 'auto-height';
  /** Text blocks + bound labels: 400..800 weight and letter spacing in px (design polish). */
  fontWeight?: number;
  letterSpacing?: number;
  /** Text blocks: hyperlink target (Ctrl+K on the selected text). */
  link?: string;
  /** Bound labels: vertical alignment inside the container shape (S5). */
  verticalAlign?: 'top' | 'middle' | 'bottom';
  startBinding?: ArrowBinding;
  endBinding?: ArrowBinding;
  editMode?: EditMode;
  pointRadiuses?: number[];
  /** Arrow/line path style: straight polyline (default), smooth curve, or orthogonal elbow. */
  pathMode?: 'straight' | 'curved' | 'elbow';
  startArrowhead?: ArrowheadStyle;
  endArrowhead?: ArrowheadStyle;
  canvasStyleExt?: CanvasStyleExt;
  groupId?: string;
  isFolded?: boolean;
  foldingEnabled?: boolean;
  linkUrl?: string;
  /** For text blocks: id of the shape/arrow this label is bound to (Excalidraw-style bound text). */
  containerId?: string;
}

/** @deprecated Use BentoLayoutItem from '@/components/bento/types' instead. */
export type WidgetType = 'header' | 'all-files' | 'folders' | 'tasks' | 'upcoming-tasks' | 'overdue-tasks' | 'inbox-tasks' | 'pinned' | 'recent' | 'quick-links' | 'timer' | 'clock' | 'habit-grid' | 'mood' | 'journal' | 'goals' | 'routines' | 'planner' | 'today-overview' | 'knowledge-topic-browser' | 'knowledge-search' | 'knowledge-tags';

/** @deprecated Use BentoLayoutItem from '@/components/bento/types' instead. */
export type WidgetSize = 'S' | 'M' | 'L';

/** @deprecated Use BentoLayoutItem from '@/components/bento/types' instead. */
export interface WidgetConfig {
  id: string;
  type: WidgetType;
  size: WidgetSize;
  gridColumn?: string;
  gridRow?: string;
  data?: any;
}

export interface Entity {
  id: string;
  title: string;
  type: EntityType;
  parentId: string | null;
  lastModified: number;
  icon?: string;
  tags?: string[];
  content?: EditorBlock[];
  /** Raw Markdown body (source of truth for the solid-page note editor). */
  markdown?: string;
  widgetLayout?: WidgetConfig[];
  /** Vault-relative path: the file for note/canvas, the folder for folder/workspace.
   *  Set by vault hydration; the vault sync layer uses it for API calls. */
  filePath?: string;

  pairedEntityId: string | null;
  sortOrder?: number;
  syncMode: SyncMode;
  /** Brain-only Memory: hidden from workspace/unsorted views, visible on brain canvas. */
  brainOnly?: boolean;
  /** Optional font family style for the note: 'serif' (default) or 'sans'. */
  fontFamily?: 'serif' | 'sans';
  /** Workspace description (entities.description). */
  description?: string | null;
  /** Canvas background color ('default' or hex string). */
  canvasBgColor?: string;
  /** Canvas background opacity (0 to 1). */
  canvasBgOpacity?: number;
  /** Canvas background pattern ('none' | 'grid' | 'dots'). */
  canvasPattern?: 'none' | 'grid' | 'dots';
  /** Canvas background pattern opacity (0 to 1). */
  canvasPatternOpacity?: number;
  /** Canvas background pattern color ('default' or hex string). */
  canvasPatternColor?: string;
}

export interface SubTask {
  id: string;
  text: string;
  completed: boolean;
}

export interface TaskAttachment {
  name: string;
  url: string;
  type: 'image' | 'audio' | 'video' | 'file' | 'pdf';
  uploading?: boolean;
  tempId?: string;
}

export interface AppTask {
  id: string;
  title: string;
  completed: boolean;
  lastModified: number;
  dueDate?: string;
  endDate?: string;
  includeTime?: boolean;
  reminder?: string;
  userDueDate?: string;
  entityId?: string | null;
  note?: string;
  description?: string;
  color?: string;
  priority?: 'low' | 'medium' | 'high' | null;
  subtasks?: SubTask[];
  difficulty?: number;
  status?: 'todo' | 'in-progress' | 'done';
  position?: number | null;
  createdAt?: number;
  completedAt?: number;
  syncMode: SyncMode;
  attachments?: TaskAttachment[];
  tag?: string;
}

export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'notifications'
  | 'shortcuts'
  | 'models'
  | 'providers'
  | 'personalization'
  | 'usage'
  | 'system'
  | 'machines'
  | 'about';

export interface PendingModeWrite {
  entityIds: string[];
  taskIds: string[];
  action: 'purge' | 'clear';
  mode: SyncMode;
}

export type ModalType =
  | null
  | { kind: 'newItem'; parentId?: string | null; initialType?: EntityType }
  | { kind: 'deleteConfirm'; entityId?: string; entityIds?: string[]; isChat?: boolean }
  | { kind: 'localOnlyConfirm'; workspaceId: string }
  | { kind: 'moveTo'; entityId: string }
  | { kind: 'rename'; entityId: string }
  | { kind: 'settings'; tab?: SettingsTab }
  | { kind: 'newVault'; fromSettings?: boolean }
  | { kind: 'addVault'; fromSettings?: boolean }
  | { kind: 'mediaViewer'; url: string; mediaType: 'image' | 'audio' | 'video' | 'file' | 'pdf'; description?: string; messageId?: string; title?: string }
  | { kind: 'summaryPreview'; summary: string }
  | { kind: 'pdfExport'; entityId: string; entityTitle: string; blocks: EditorBlock[]; fontFamily?: 'sans' | 'serif' | 'mono' }
  | { kind: 'pageShare'; entityId: string; entityTitle: string }
  | { kind: 'deleteAllDataConfirm' }
  | { kind: 'deleteVaultConfirm'; path: string; name: string }
  | { kind: 'deleteAccountConfirm' };

export type EditingSource = 'sidebar' | 'sidebar-section' | 'header' | 'view' | 'favorites' | 'recent' | 'canvas' | 'editor' | 'modal' | 'all-files' | 'folders' | 'vault' | 'sidebar-toggle' | 'tab';

export interface PipelineStep {
  chain: string
  goal: string
  status: 'pending' | 'running' | 'done' | 'failed'
  label?: string
  output?: string
}

export interface AIAttachment {
  type: 'image' | 'audio' | 'file' | 'pdf' | 'text';
  url: string;
  name: string;
  uploading?: boolean;
  tempId?: string;
  textContent?: string;
}

export interface AIMessage {
  id?: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content?: string;
  intentTag?: string;
  isHidden?: boolean;
  thought?: string;
  timestamp?: number;
  tool_calls?: any[];
  tool_call_id?: string;
  name?: string;
  model?: string;
  attachments?: AIAttachment[];
  logId?: number;
  citations?: string[];
  model_chain?: string;
  classification_trace?: any[];
  routing_trace?: any[];
  tokens_used?: number;
  hasRevealed?: boolean;
  pipelineSteps?: PipelineStep[];
  image_description?: string;
  image_prompt?: string;
  status?: string;
  interrupted?: boolean;
  transcript_md?: string;
  toolResults?: Array<{
    type: string
    id?: string
    title?: string
    content_preview?: string
    success: boolean
    error?: string
  }>;
  advisor_questions?: string
  advisor_state?: string
  variants?: string[]
  variantIndex?: number
}

export interface AISessionContext {
  distilled_summary: string | null;
  token_usage_total: number;
  context_limit: number;
  compaction_threshold: number;
  active_mode?: BotMode;
}

export interface AdvisorSessionState {
  phase: 'planning' | 'ready' | 'pass'
  round: number
  conversation: Array<{ role: 'advisor' | 'user', content: string }>
  gatheredConstraints: string[]
  ready: boolean
  finalBrief?: string
  approvedPlan?: string
  originalPrompt: string
}

export interface AICursor {
  id?: string;
  type: 'writing' | 'reading' | 'thinking' | 'searching' | 'executing' | 'generating_image' | string;
  message?: string;
}

export type ModelStatus = 'checking' | 'free' | 'limited' | 'paid' | 'offline';

export interface PriorityModel {
  id: string;
  name: string;
  status: ModelStatus;
}

export interface ProjectQuota {
  projectId: string;
  quotas: Array<{
    model: string;
    metric: string;
    limit: string;
    usage: string;
  }>;
  timestamp: string;
}

export type BotMode = 'default' | 'pro'

export type FlowIntentCategory = 'tool_call' | 'web_search' | 'complex' | 'medium' | 'fast' | 'image_generation' | 'audio_voice' | 'CLASSIFIER';

export interface FlowRouterModel {
  id: string;
  label: string;
  provider: 'openrouter' | 'gemini' | 'google' | 'groq' | 'local' | 'vault' | 'cloudflare' | 'huggingface' | 'pollinations' | 'siliconflow';
  enabled: boolean;
  dailyLimit: number | null;
  openrouter_provider?: string;
  isPaid?: boolean;
}

export interface FlowRouterCategory {
  key: FlowIntentCategory;
  label: string;
  description: string;
  models: FlowRouterModel[];
  hidden?: boolean;
}

export interface FlowRouterConfig {
  enabled: boolean;
  preferKeyRotation: boolean;
  categories: FlowRouterCategory[];
  version?: number;
}

export interface CloudModel {
  id: string;
  label: string;
  provider: string;
  description?: string;
  isFree?: boolean;
  isThinking?: boolean;
  isDisabled?: boolean;
}

export interface AIRequestLog {
  id: string;
  model: string;
  modelId: string;
  modelLabel?: string;
  category: string;
  status: 'success' | 'error' | 'retrying';
  duration: number;
  tokens?: number;
  timestamp: string;
  provider?: string;
}

export interface DeletedPageInfo {
  id: string;
  title: string;
  type: EntityType;
  path?: string;
}

export interface AppState {
  entities: Entity[];
  tasks: AppTask[];
  gracePeriodEndsAt: number | null;

  /** True once the vault bootstrap has been applied to the store. */
  vaultReady: boolean;
  vaultInfo: { path: string; name: string; exists: boolean } | null;
  trackerFilterTags: string[];
  trackerFilterEntityIds: string[];
  /** Top-level folder ids hidden from the Tracker's folder filter chips (UI pref, default: none hidden). */
  hiddenTaskFilterFolderIds: string[];


  activeEntityId: string | null;
  navigationHistory: string[];
  historyIndex: number;
  recentEntityIds: string[];
  syncCursors: Record<'entities' | 'tasks', number>;

  openTabIds: string[];
  /** Unified fullscreen header tab order (mixed documents + chat sessions): `doc:<id>` / `chat:<key>`. */
  headerTabOrder: string[];
  activeTabId: string | null;
  /** Open pages whose files vanished from disk — kept so the view can show a deleted notice. */
  deletedPages: Record<string, DeletedPageInfo>;
  markPageDeleted: (page: DeletedPageInfo) => void;
  clearDeletedPage: (id: string) => void;
  readModeStates: Record<string, boolean>;

  favoriteIds: string[];
  collapsedIds: string[];
  modal: ModalType;
  contextMenu: { entityId: string | null; x: number; y: number; source: EditingSource } | null;
  editingEntity: { id: string; source: EditingSource } | null;
  editingEntityId: string | null;
  editingSource: string | null;
  theme: 'dark' | 'light';
  isSidebarCollapsed: boolean;
  isSidebarPinned: boolean;
  sidebarWidth: number;
  isToolbarVisible: boolean;
  isChatNewNoteButtonVisible: boolean;
  isChatTabVisible: boolean;
  toolbarPosition: { x: number; y: number } | null;
  splitViewActive: boolean;
  splitViewLeftId: string | null;
  splitViewRightId: string | null;
  /** Which side the chat column took in the last split layout (restored when split is reopened). */
  splitChatSide: 'left' | 'right';
  setSidebarTab: (tab: 'home' | 'chat' | 'code') => void;
  /** Fullscreen only: sidebar section tab (Home files vs Chat list), independent of focused header tab. */
  sidebarTab: 'home' | 'chat' | 'code';
  /** Which split column last received interaction (drives sidebar context in split view). */
  splitActiveColumn: 'left' | 'right';
  splitViewPinned: boolean;
  /** Per-column back/forward history (ids shown in each column). */
  columnHistory: { left: { stack: string[]; idx: number }; right: { stack: string[]; idx: number } };
  splitViewPosition: number;
  columnDragOver: 'left' | 'right' | null;
  isFullWidth: boolean;
  isTabsHeaderVisible: boolean;
  appStyle: 'v1' | 'v2' | 'v3';
  dashboardLayout: WidgetConfig[];
  defaultDashboardLayout: WidgetConfig[];
  isDashboardEditing: boolean;

  aiMessages: AIMessage[];
  aiApiKey: string | null;
  isTaskPanelOpen: boolean;
  activeTaskId: string | null;
  taskPanelPresets: Partial<AppTask> | null;
  taskPanelWidth: number;
  isAILoading: boolean;
  aiCursor: AICursor | null;
  aiBehaviorMode: 'fast' | 'thinking' | 'auto';
  aiClassificationModelId: string;
  imageProvider: 'pollinations' | 'puter';

  aiAbortController: AbortController | null;
  copiedBlock: EditorBlock | null;
  sidebarSectionSettings: Record<SidebarSectionId, SidebarSectionSettings>;
  trackerColumnSortModes: Record<string, TrackerSortMode>;
  trackerColumnSortLocks: Record<string, boolean>;
  hiddenEntityIds: string[];
  isCommandPaletteOpen: boolean;
  selectedSidebarIds: string[];
  // Multi-selected tasks in the tracker (for group move/delete via shift+click).
  selectedTaskIds: string[];
  // Right-click context menu over a kanban task.
  taskContextMenu: { taskId: string; column: string; x: number; y: number } | null;
  lastSaved: number | null;
  aiSessionContext: AISessionContext | null;
  activeMode: BotMode;
  activeReplyMessage: AIMessage | null;
  thinkingEnabled: boolean;
  advisorEnabled: boolean;
  pendingAdvisorState: AdvisorSessionState | null;
  assistantInput: string;
  showPaidModels: boolean;
  isInitialSync: boolean;
  /** Timestamp (Date.now()) of the last completed cloud load+merge. Entities
   *  last modified after this timestamp are new/unsynced and survive absence
   *  from the cloud response; entities last modified before it are dropped. */
  lastSyncCompletedAt: number;
  onboarding: { tourSeen: boolean; proTourSeen: boolean };
  pendingModeWrites: PendingModeWrite[];
  pendingCompaction: boolean;
  isCompacting: boolean;
  manualTimezone: string | null;
  /** Soft AI reply length bias: concise | balanced | detailed */
  responseStyle: 'concise' | 'balanced' | 'detailed';
  /** Default reply language code, or 'auto' */
  replyLanguage: string;
  chatInputs: Record<string, string>;
  loadingStatesMap: Record<string, boolean>;
  abortControllersMap: Record<string, AbortController | null>;

  setManualTimezone: (tz: string | null) => void;
  setResponseStyle: (style: 'concise' | 'balanced' | 'detailed') => void;
  setReplyLanguage: (lang: string) => void;
  chatMessagesMap: Record<string, AIMessage[]>;
  applyInstantDowngradeLock: () => void;
  sessionContextsMap: Record<string, any>;
  shortcuts: Record<string, Shortcut[]>;
  cachedDisplayName: string;

  // Chat page state
  activeChatId: string | null;
  activeBrainId: string | null;
  newEmptyChatId: string | null;
  isTempChat: boolean;
  pendingNewChat: boolean;
  showTempNotice: boolean;
  tempChatMessages: AIMessage[];
  chatHistoryOpen: boolean;
  chatConversations: ChatConversation[];
  isChatHistoryLoading: boolean;
  isChatMessagesLoading: boolean;
  tempChatGreeting: string | null;
  setShowTempNotice: (show: boolean) => void;

  // Actions
  setShortcutsState: (shortcuts: Record<string, Shortcut[]>) => void;
  setShortcuts: (contextId: string, list: Shortcut[]) => void;
  addShortcut: (contextId: string, label: string, value: string, type: 'url' | 'entity') => void;
  removeShortcut: (contextId: string, id: string) => void;
  setCachedDisplayName: (name: string) => void;
  setDashboardLayout: (layout: WidgetConfig[]) => void;
  setIsDashboardEditing: (editing: boolean) => void;
  resetDashboardLayout: () => void;
  stopAIGeneration: () => void;
  add_note: (title: string, content: string, parentId?: string | null) => void;
  toggleTheme: () => void;
  setReadMode: (entityId: string, value: boolean) => void;
  toggleSidebar: () => void;
  toggleSidebarPinned: () => void;
  setSidebarWidth: (width: number) => void;
  toggleToolbar: () => void;
  setToolbarVisible: (visible: boolean) => void;
  setChatNewNoteButtonVisible: (visible: boolean) => void;
  setChatTabVisible: (visible: boolean) => void;
  setToolbarPosition: (pos: { x: number; y: number } | null) => void;
  toggleSplitView: () => void;
  setColumnEntity: (column: 'left' | 'right', entityId: string | null) => void;
  togglePin: () => void;
  swapColumns: () => void;
  columnBack: (column: 'left' | 'right') => void;
  columnForward: (column: 'left' | 'right') => void;
  exitSplitView: () => void;
  setSplitViewPosition: (pos: number) => void;
  setSplitActiveColumn: (column: 'left' | 'right') => void;
  setColumnDragOver: (col: 'left' | 'right' | null) => void;
  toggleFullWidth: () => void;
  toggleTabsHeader: () => void;
  setAppStyle: (style: 'v1' | 'v2' | 'v3') => void;
  setRecentEntityIds: (ids: string[]) => void;
  /** Push a document (note/canvas/page) to the front of Dashboard → Recents. No-op for main pages, unknown ids and the already-first id. */
  recordRecentEntity: (id: string | null | undefined) => void;
  setSyncCursor: (table: 'entities' | 'tasks', ts: number) => void;
  /** Clear the local UI cache (localStorage) and reload; vault files stay on disk. */
  clearLocalCache: () => void;
  setTrackerFilterTags: (tags: string[]) => void;
  setTrackerFilterEntityIds: (ids: string[]) => void;
  toggleTrackerFilterTag: (tag: string) => void;
  toggleTrackerFilterEntityId: (id: string) => void;
  /** Show/hide a folder in the Tracker's folder filter chips. */
  toggleTaskFilterFolderHidden: (id: string) => void;
  clearTrackerFilters: () => void;
  clearTrackerFilterTags: () => void;
  clearTrackerFilterEntityIds: () => void;
  setAIKey: (key: string | null) => void;
  openTaskPanel: (taskId: string, presets?: Partial<AppTask>) => void;
  closeTaskPanel: () => void;
  setTaskPanelWidth: (width: number) => void;
  clearAIChat: () => void;
  compactAIChat: () => Promise<void>;
  saveTempChat: () => Promise<void>;
  setAIHistory: (messages: AIMessage[]) => void;
  setAICursor: (cursor: AICursor | null) => void;
  setAIBehaviorMode: (mode: 'fast' | 'thinking' | 'auto') => void;
  setActiveMode: (mode: BotMode) => void;
  setThinkingEnabled: (enabled: boolean) => void;
  setAdvisorEnabled: (enabled: boolean) => void;
  setPendingAdvisorState: (state: AdvisorSessionState | null) => void;
  setReplyMessage: (msg: AIMessage | null) => void;
  setAIClassificationModelId: (id: string) => void;
  setShowPaidModels: (show: boolean) => void;
  setAssistantInput: (input: string) => void;
  setAISessionContext: (context: AISessionContext | null) => void;
  fetchAISessionContext: (chatId: string) => Promise<void>;
  finishAILoading: (chatId?: string) => Promise<void>;
  markMessageRevealed: (messageId: string) => void;
  sendAIMessage: (content: string, attachments?: AIAttachment[], pageContext?: string, isHidden?: boolean) => Promise<void>;
  regenerateAIMessage: (messageId: string, userContent: string, userAttachments?: AIAttachment[]) => Promise<void>;
  setVariantIndex: (messageId: string, index: number) => void;
  setActiveEntityId: (id: string | null, opts?: { keepTabs?: boolean }) => void;
  addTab: (id?: string) => void;
  removeTab: (id: string) => void;
  setActiveTab: (id: string | null) => void;
  setOpenTabs: (ids: string[]) => void;
  /** Reorder the unified fullscreen header tabs (documents + chat sessions mixed). */
  reorderHeaderTab: (fromKey: string, toKey: string) => void;
  setNavigationState: (id: string | null, history: string[], index: number) => void;
  goBack: () => void;
  goForward: () => void;
  syncUIStateToCloud: () => void;
  addEntity: (entity: Partial<Entity> & { type: EntityType; title: string }) => string;
  deleteEntity: (id: string) => void;
  fixDatabaseIntegrity: () => Promise<void>;
  moveEntity: (id: string, newParentId: string | null) => void;
  reorderEntities: (orderedIds: string[]) => void;
  renameEntity: (id: string, newTitle: string) => void;
  /** Update workspace title + description (entities.description, max 500). */
  updateFolderDescription: (id: string, title: string, description: string) => void;
  duplicateEntity: (id: string) => string | undefined;
  setEntityIcon: (id: string, icon: string) => void;
  setEditingEntityId: (id: string | null, source?: EditingSource | null) => void;
  clearEditingEntityId: () => void;
  setSectionSortMode: (sectionId: SidebarSectionId, mode: SortMode) => void;
  setSectionItemLimit: (sectionId: SidebarSectionId, limit: number) => void;
  toggleEntityVisibility: (id: string) => void;
  moveEntityInList: (id: string, direction: 'up' | 'down') => void;
  insertSidebarDivider: (parentId: string | null) => void;
  toggleCommandPalette: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  updateEntityContent: (id: string, content: any) => void;
  updateEntityMeta: (id: string, meta: Partial<Entity>) => void;
  addTagToEntity: (id: string, tag: string) => void;
  removeTagFromEntity: (id: string, tag: string) => void;
  updateTagInEntity: (id: string, oldTag: string, newTag: string) => void;
  setTagsForEntity: (id: string, tags: string[]) => void;
  addEmptyTag: (id: string) => void;
  toggleFavorite: (id: string) => void;
  toggleCollapsed: (id: string) => void;
  addTask: (task: Partial<AppTask> & { title: string }) => Promise<{ error: any }>;
  toggleTask: (id: string) => void;
  deleteTask: (id: string) => void;
  clearCompletedTasks: () => void;
  setTrackerColumnSortMode: (columnId: string, mode: TrackerSortMode) => void;
  toggleTrackerColumnSortLock: (columnId: string) => void;
  // Task multi-selection (tracker)
  toggleTaskSelection: (id: string) => void;
  setSelectedTaskIds: (ids: string[]) => void;
  clearTaskSelection: () => void;
  openTaskContextMenu: (taskId: string, column: string, x: number, y: number) => void;
  closeTaskContextMenu: () => void;
  updateTask: (id: string, updates: Partial<AppTask>) => Promise<{ error: any }>;
  _syncedToolCallIds: Set<string>;
  syncToolResults: (toolResults: any[]) => void;
  updateWidgetLayout: (entityId: string, layout: WidgetConfig[]) => void;
  sortEntities: (criteria: 'title' | 'lastModified') => void;
  sortTasks: (criteria: 'title' | 'dueDate') => void;
  setEntities: (entities: Entity[]) => void;
  setTasks: (tasks: AppTask[]) => void;
  setSyncMode: (entityId: string, mode: SyncMode) => Promise<void>;
  queuePendingModeWrite: (write: PendingModeWrite) => void;
  setLastSaved: (time: number | null) => void;
  openModal: (modal: ModalType) => void;
  closeModal: () => void;
  openContextMenu: (entityId: string | null, x: number, y: number, source: EditingSource) => void;
  closeContextMenu: () => void;
  copyBlock: (block: EditorBlock) => void;
  pasteBlock: (entityId: string, afterBlockId: string) => void;
  setSelectedSidebarIds: (ids: string[]) => void;
  clearSelectedSidebarIds: () => void;

  // Chat page actions
  setActiveChatId: (id: string | null) => void;
  setActiveBrainId: (id: string | null) => void;
  setIsTempChat: (temp: boolean) => void;
  setChatHistoryOpen: (open: boolean) => void;
  startTempChat: (options?: { preservePage?: boolean }) => Promise<void>;
  startNewChat: (options?: { preservePage?: boolean }) => Promise<void>;
  cleanupActiveChatIfEmpty: () => Promise<void>;
  loadConversation: (id: string) => Promise<void>;
  deleteChatConversation: (id: string) => Promise<void>;
  renameChatConversation: (id: string, title: string) => Promise<void>;
  toggleFavoriteChatConversation: (id: string, is_favorite: boolean) => Promise<void>;
  loadChatConversations: () => Promise<void>;
  openChatInPage: () => void;
  setInitialSync: (isInitialSync: boolean) => void;
  setLastSyncCompletedAt: (ts: number) => void;
  setOnboardingTourSeen: (seen: boolean) => void;
  setOnboardingProTourSeen: (seen: boolean) => void;
}

export interface Shortcut {
  id: string;
  type: 'url' | 'entity';
  label: string;
  value: string;
  icon?: string;
}
