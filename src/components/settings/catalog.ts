import type { SettingsTab } from "@/data/store.types";
import pkg from "../../../package.json";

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
      { id: "commandPalette", label: "Command palette", tokens: ["Mod", "Space"] },
      { id: "search", label: "Search", tokens: ["Mod", "P"] },
      { id: "settings", label: "Open settings", tokens: ["Mod", "Shift", ","] },
      { id: "toggleSidebar", label: "Toggle sidebar", tokens: ["Mod", "\\"] },
    ],
  },
  {
    label: "Create",
    items: [
      { id: "newNote", label: "New note", tokens: ["Mod", "N"] },
      { id: "newCanvas", label: "New design page", tokens: ["Mod", "Shift", "C"] },
      { id: "newTask", label: "New task", tokens: ["Mod", "Shift", "T"] },
    ],
  },
  {
    label: "Chat",
    items: [
      { id: "chatPrevPrompt", label: "Previous prompt", tokens: ["Alt", "↑"] },
      { id: "chatNextPrompt", label: "Next prompt", tokens: ["Alt", "↓"] },
      { id: "chatFind", label: "Find in chat", tokens: ["Mod", "F"] },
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

/** Shown on Settings → About; comes from package.json so releases never show a stale version. */
export const APP_VERSION: string = pkg.version;

export const REPO_URL = "https://github.com/mishattsoy-netizen/flowr";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / 1024 ** i;
  return `${i === 0 ? Math.round(v) : v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}
