/**
 * Stroke width presets (thin/medium/bold), applied to shape borders and arrow/line strokes.
 *
 * This is the single source of truth: the style panel renders these options and arrow
 * creation reads the same values, so the width a new arrow is drawn with always matches the
 * option the panel shows as selected. Duplicating the numbers in either place is what made
 * the in-progress arrow preview a different thickness from the placed arrow.
 */
export const STROKE_WIDTH_PRESETS = [
  { key: 'thin' as const, width: 2, iconStroke: 2 },
  { key: 'medium' as const, width: 3.5, iconStroke: 3.5 },
  { key: 'bold' as const, width: 6, iconStroke: 5.5 },
] as const;

export type StrokeWidthPreset = (typeof STROKE_WIDTH_PRESETS)[number]['key'];

/** Width used before the user has picked a preset. Deliberately the thin preset, because
 *  that is what the panel highlights and therefore what the user believes they are drawing. */
export const DEFAULT_STROKE_WIDTH = STROKE_WIDTH_PRESETS[0].width;

export function strokeWidthToPreset(width: number | undefined): StrokeWidthPreset {
  const w = width ?? 1.5;
  let best: (typeof STROKE_WIDTH_PRESETS)[number] = STROKE_WIDTH_PRESETS[0];
  let bestDist = Infinity;
  for (const p of STROKE_WIDTH_PRESETS) {
    const d = Math.abs(p.width - w);
    if (d < bestDist) { bestDist = d; best = p; }
  }
  return best.key;
}
