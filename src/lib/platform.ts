/**
 * OS-aware keyboard labels. Shortcuts are stored as platform-neutral tokens
 * ("Mod" = the primary modifier: ⌘ on macOS, Ctrl on Windows/Linux) and
 * rendered per platform, so Windows never shows a ⌘ key.
 */

export type Platform = "mac" | "windows" | "linux";

const TOKEN_LABELS: Record<string, Partial<Record<Platform, string>>> = {
  Mod: { mac: "⌘", windows: "Ctrl", linux: "Ctrl" },
  Shift: { mac: "⇧", windows: "Shift", linux: "Shift" },
  Alt: { mac: "⌥", windows: "Alt", linux: "Alt" },
  Ctrl: { mac: "⌃", windows: "Ctrl", linux: "Ctrl" },
};

const NAMED_KEYS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  " ": "Space",
  Escape: "Esc",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
};

const MODIFIER_KEYS = new Set(["Control", "Meta", "Alt", "Shift", "CapsLock", "AltGraph", "OS", "Unidentified", "Dead"]);

/** Display order of modifiers: category order differs between mac and the rest. */
const MODIFIER_RANK: Record<string, Record<Platform, number>> = {
  Mod: { mac: 4, windows: 0, linux: 0 },
  Ctrl: { mac: 0, windows: 1, linux: 1 },
  Alt: { mac: 2, windows: 2, linux: 2 },
  Shift: { mac: 3, windows: 3, linux: 3 },
};

export function detectPlatform(navPlatform = "", userAgent = ""): Platform {
  const p = navPlatform || "";
  const ua = userAgent || "";
  if (/mac/i.test(p) || /mac os x|macintosh/i.test(ua)) return "mac";
  if (/win/i.test(p) || /windows/i.test(ua)) return "windows";
  if (/linux|x11/i.test(p) || /linux/i.test(ua)) return "linux";
  return "windows";
}

/** Label for one token on a platform ("Mod" → "⌘" / "Ctrl", "K" → "K"). */
export function keyTokenLabel(token: string, platform: Platform): string {
  const mapped = TOKEN_LABELS[token];
  if (mapped) return mapped[platform] ?? token;
  if (token.length === 1) return token.toUpperCase();
  return NAMED_KEYS[token] ?? token;
}

export interface NormalizedKeyEvent {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/**
 * Turn a keydown into platform-neutral tokens, or null when only a modifier
 * was pressed (or the key cannot be used in a shortcut).
 */
export function shortcutFromEvent(e: NormalizedKeyEvent, platform: Platform): string[] | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  const tokens: string[] = [];
  // The primary modifier is Mod everywhere; a non-primary Ctrl on mac stays Ctrl.
  const primary = platform === "mac" ? e.metaKey : e.ctrlKey;
  if (platform === "mac" && e.ctrlKey) tokens.push("Ctrl");
  if (primary) tokens.push("Mod");
  if (e.altKey) tokens.push("Alt");
  if (e.shiftKey) tokens.push("Shift");
  const key = NAMED_KEYS[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  if (!key) return null;
  tokens.push(key);
  return tokens;
}

/** Sort modifier tokens into the conventional order for the platform. */
export function orderTokens(tokens: string[], platform: Platform): string[] {
  const mods = tokens.filter((t) => t in MODIFIER_RANK);
  const rest = tokens.filter((t) => !(t in MODIFIER_RANK));
  mods.sort((a, b) => MODIFIER_RANK[a][platform] - MODIFIER_RANK[b][platform]);
  return [...mods, ...rest];
}

/** Plain-text shortcut, e.g. "Ctrl+K" on Windows, "⌘K" on macOS. */
export function formatShortcut(tokens: string[], platform: Platform): string {
  const labels = orderTokens(tokens, platform).map((t) => keyTokenLabel(t, platform));
  return platform === "mac" ? labels.join("") : labels.join("+");
}

/** The current platform at runtime (safe before hydration: defaults to windows). */
export function currentPlatform(): Platform {
  if (typeof navigator === "undefined") return "windows";
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return detectPlatform(nav.userAgentData?.platform || nav.platform || "", nav.userAgent || "");
}

/** Keycap tokens for display: ["Ctrl", "+", "K"] pieces are handled by the UI. */
export function shortcutDisplayTokens(tokens: string[], platform: Platform): string[] {
  return orderTokens(tokens, platform).map((t) => keyTokenLabel(t, platform));
}
