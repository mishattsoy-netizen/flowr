/**
 * Interface zoom (Settings → Appearance → Interface scale): 90–110% in steps of 5.
 * Pure helpers so the pill selector, the Ctrl/Cmd + − 0 keys and the Electron IPC all agree.
 */

export const ZOOM_MIN = 90;
export const ZOOM_MAX = 110;
export const ZOOM_STEP = 5;
export const ZOOM_DEFAULT = 100;

export const ZOOM_STOPS: number[] = Array.from(
  { length: (ZOOM_MAX - ZOOM_MIN) / ZOOM_STEP + 1 },
  (_, i) => ZOOM_MIN + i * ZOOM_STEP,
);

/** Round to the nearest 5% step and clamp to 90–110; non-numbers fall back to 100. */
export function clampZoom(pct: unknown): number {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return ZOOM_DEFAULT;
  const stepped = Math.round(pct / ZOOM_STEP) * ZOOM_STEP;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, stepped));
}

export interface ZoomKeyEvent {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/** New zoom percent for a keyboard event, or null when the key is not a zoom shortcut. */
export function zoomForEvent(e: ZoomKeyEvent, current: number): number | null {
  const mod = !!e.metaKey || !!e.ctrlKey;
  if (!mod || e.altKey) return null;
  if (e.key === "=" || e.key === "+") return clampZoom(clampZoom(current) + ZOOM_STEP);
  if (e.key === "-" || e.key === "_") return clampZoom(clampZoom(current) - ZOOM_STEP);
  if (e.key === "0") return ZOOM_DEFAULT;
  return null;
}
