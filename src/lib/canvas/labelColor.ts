/**
 * Bound-label contrast (canvas text QA fix). New shapes default to a light fill
 * (`#e8e8e1`) while bound labels defaulted to `var(--bone-100)` (near-white) — typed text
 * on a shape was white-on-white and invisible. These helpers pick a readable label colour
 * from the container's fill (and its opacity: sticky notes are a 30 % amber wash over the
 * dark canvas, so they still want light text).
 */

export const LABEL_LIGHT = 'var(--bone-100)';
export const LABEL_DARK = '#1c1c1b';

/** Perceived luminance 0..1 of a hex colour (#rgb / #rrggbb), or null when not a hex colour. */
export function fillLuminance(fill?: string | null): number | null {
  if (!fill) return null;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(fill.trim());
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** True when the fill (after its opacity, over the dark canvas) reads as a light surface. */
export function isLightFill(fill?: string | null, fillOpacity?: number | null): boolean {
  if (!fill || fill === 'transparent' || fill === 'none') return false;
  const lum = fillLuminance(fill);
  if (lum == null) return false;
  const op = fillOpacity == null ? 1 : Math.max(0, Math.min(1, fillOpacity));
  return lum * op > 0.45;
}

/** Colour for a NEW bound label created on a container with this fill. */
export function labelColorForFill(fill?: string | null, fillOpacity?: number | null): string {
  return isLightFill(fill, fillOpacity) ? LABEL_DARK : LABEL_LIGHT;
}

/**
 * Render colour for a label: a label left at the default light stroke flips to dark text on
 * a light fill (heals shapes/texts created before the contrast fix); an explicit stroke wins.
 */
export function effectiveLabelColor(
  stroke: string | undefined,
  fill?: string | null,
  fillOpacity?: number | null,
): string {
  const isDefault = !stroke || stroke === LABEL_LIGHT;
  if (isDefault && isLightFill(fill, fillOpacity)) return LABEL_DARK;
  return stroke || LABEL_LIGHT;
}
