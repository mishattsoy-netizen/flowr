import type { SettingsTab } from "@/data/store.types";

/** Static metadata shared by the settings pages (shortcuts, plugin catalog, …). */

export interface ShortcutDef {
  id: string;
  label: string;
  /** Platform-neutral tokens: Mod = ⌘ on macOS / Ctrl elsewhere. */
  tokens: string[];
}

export interface ShortcutGroup {
  label: string;
  items: ShortcutDef[];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    label: "General",
    items: [
      { id: "commandPalette", label: "Command palette", tokens: ["Mod", "K"] },
      { id: "search", label: "Search", tokens: ["Mod", "P"] },
      { id: "settings", label: "Open settings", tokens: ["Mod", ","] },
      { id: "toggleSidebar", label: "Toggle sidebar", tokens: ["Mod", "\\"] },
    ],
  },
  {
    label: "Create",
    items: [
      { id: "newNote", label: "New note", tokens: ["Mod", "N"] },
      { id: "newCanvas", label: "New canvas", tokens: ["Mod", "Shift", "C"] },
      { id: "newTask", label: "New task", tokens: ["Mod", "Shift", "T"] },
    ],
  },
  {
    label: "Workspace",
    items: [
      { id: "splitView", label: "Toggle split view", tokens: ["Mod", "E"] },
      { id: "aiChat", label: "Open AI chat", tokens: ["Mod", "J"] },
    ],
  },
];

export const DEFAULT_SETTINGS_TAB: SettingsTab = "general";
