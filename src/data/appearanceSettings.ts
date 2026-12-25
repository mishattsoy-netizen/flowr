"use client";

import { TONES } from "@/lib/palette";
import { localClient } from "@/data/localClient";
import { clampZoom, ZOOM_DEFAULT } from "@/lib/zoom";

/**
 * Settings → Appearance (dark-safe set): accent colour, app font, sidebar density, reduce motion,
 * plus the colour mode stored in the same config section (applied in B.4 with the light theme pass).
 * Loaded once at app start and applied to <html>, so every page picks it up without a Settings visit.
 */

export type AppearanceAccent = "blue" | "violet" | "cyan" | "amber" | "red" | "graphite";
export type AppearanceTheme = "auto" | "dark" | "light";

export interface AppearanceSettings {
  theme: AppearanceTheme;
  accent: AppearanceAccent;
  font: "sans" | "serif";
  sidebar_density: "comfortable" | "compact";
  reduce_motion: boolean;
  /** Colour note/canvas/interactive icons in the sidebar like tabs (default on). */
  sidebar_colored_icons: boolean;
  /** Interface zoom percent (90–125, steps of 5). Electron applies it as setZoomFactor(pct / 100). */
  interface_zoom: number;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: "dark",
  accent: "blue",
  font: "sans",
  sidebar_density: "comfortable",
  reduce_motion: false,
  sidebar_colored_icons: true,
  interface_zoom: ZOOM_DEFAULT,
};

/** Accent id → swatch from the shared palette (no invented colours). */
export const ACCENT_COLORS: Record<AppearanceAccent, string> = {
  blue: TONES.blue,
  violet: TONES.purple,
  cyan: TONES.cyan,
  amber: TONES.amber,
  red: TONES.red,
  graphite: TONES.gray,
};

const ACCENT_IDS = Object.keys(ACCENT_COLORS) as AppearanceAccent[];

export const ACCENT_LABELS: Record<AppearanceAccent, string> = {
  blue: "Flowr blue",
  violet: "Violet",
  cyan: "Cyan",
  amber: "Amber",
  red: "Red",
  graphite: "Graphite",
};

/** `auto` maps to the theme provider's `system` value. */
export const themeToStored = (theme: AppearanceTheme): "dark" | "light" | "system" =>
  theme === "auto" ? "system" : theme;

export function hexToRgb(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "42, 120, 214";
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

export function normalizeAppearance(raw: Partial<AppearanceSettings> | undefined | null): AppearanceSettings {
  const r = raw ?? {};
  return {
    theme: r.theme === "light" || r.theme === "auto" || r.theme === "dark" ? r.theme : DEFAULT_APPEARANCE.theme,
    accent: ACCENT_IDS.includes(r.accent as AppearanceAccent) ? (r.accent as AppearanceAccent) : DEFAULT_APPEARANCE.accent,
    font: r.font === "serif" ? "serif" : "sans",
    sidebar_density: r.sidebar_density === "compact" ? "compact" : "comfortable",
    reduce_motion: r.reduce_motion === true,
    sidebar_colored_icons: r.sidebar_colored_icons !== false,
    interface_zoom: r.interface_zoom === undefined ? DEFAULT_APPEARANCE.interface_zoom : clampZoom(r.interface_zoom),
  };
}

let current: AppearanceSettings = { ...DEFAULT_APPEARANCE };
let loadPromise: Promise<AppearanceSettings> | null = null;

export function getAppearance(): AppearanceSettings {
  return current;
}

/** Write the settings onto <html>: accent CSS vars, font var, density and motion attributes. */
export function applyAppearance(settings: AppearanceSettings = current): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  // Accent → --brand-blue (+ rgb triple used by translucent brand fills).
  const hex = ACCENT_COLORS[settings.accent] ?? ACCENT_COLORS[DEFAULT_APPEARANCE.accent];
  root.style.setProperty("--brand-blue", hex);
  root.style.setProperty("--brand-blue-rgb", hexToRgb(hex));
  root.setAttribute("data-accent", settings.accent);

  // Chat font: serif renders the AI's replies (ChatMarkdown inside assistant messages) in the
  // display serif; globals.css targets html[data-chat-font="serif"] [data-msg-role="assistant"] .flowr-md.
  root.setAttribute("data-chat-font", settings.font);
  root.setAttribute("data-app-font", settings.font);

  // Sidebar density → globals.css rules keyed on this attribute.
  root.setAttribute("data-sidebar-density", settings.sidebar_density);
  // Reduce motion → globals.css rule keyed on this attribute.
  root.setAttribute("data-reduce-motion", settings.reduce_motion ? "true" : "false");
  // Sidebar icon colouring → globals.css rules keyed on this attribute.
  root.setAttribute("data-sidebar-colored-icons", settings.sidebar_colored_icons ? "true" : "false");

  // Interface zoom: real Electron zoom factor (no CSS zoom/transform — the app renders a canvas).
  // Browser preview has no bridge, so the attribute is just a marker there.
  root.setAttribute("data-interface-zoom", String(settings.interface_zoom));
  const bridge =
    typeof window === "undefined"
      ? undefined
      : (window as unknown as { flowrDesktop?: { setZoom?: (pct: number) => Promise<number> } }).flowrDesktop;
  if (bridge?.setZoom && lastAppliedZoom !== settings.interface_zoom) {
    lastAppliedZoom = settings.interface_zoom;
    void Promise.resolve(bridge.setZoom(settings.interface_zoom)).catch(() => {
      lastAppliedZoom = null;
    });
  }
  // Let an open Settings → Appearance page follow changes made from shortcuts / the sidebar.
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent("flowr:appearance", { detail: settings }));
  }
}

let lastAppliedZoom: number | null = null;

/** Load once per page load from the vault config and apply. Safe to call repeatedly. */
export async function loadAppearance(): Promise<AppearanceSettings> {
  if (!loadPromise) {
    loadPromise = localClient
      .getConfig({ base: true })
      .then((cfg) => {
        current = normalizeAppearance(cfg?.ui?.appearance as Partial<AppearanceSettings> | undefined);
        applyAppearance(current);
        return current;
      })
      .catch(() => {
        applyAppearance(current);
        return current;
      })
      .finally(() => {
        loadPromise = null;
      });
  }
  return loadPromise;
}

/**
 * Optimistic update used by the Appearance page and the sidebar theme toggle: applies at once,
 * saves to flowr.yaml, rolls back the visual state if the save fails.
 */
export async function updateAppearance(patch: Partial<AppearanceSettings>): Promise<boolean> {
  const prev = current;
  current = normalizeAppearance({ ...current, ...patch });
  applyAppearance(current);
  try {
    await localClient.patchConfig({ ui: { appearance: patch } });
    return true;
  } catch {
    current = prev;
    applyAppearance(prev);
    return false;
  }
}
