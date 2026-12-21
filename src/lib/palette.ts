/** App-wide semantic colour palette. Keep every tone pill, dot and status colour sourced from here. */
export const TONES = {
  blue: '#2A78D6',
  amber: '#D9A441',
  red: '#913021',
  redDeep: '#5A2821',
  redBright: '#E5484D',
  green: '#22C55E',
  purple: '#8B5CF6',
  cyan: '#06B6D4',
  pink: '#EC4899',
  orange: '#F97316',
  gray: '#7C8597',
} as const;

/** Categorical tag / group swatches — same order across memory, tasks, canvas and editor. */
export const TAG_SWATCHES = [
  TONES.red,
  TONES.amber,
  TONES.green,
  TONES.blue,
  TONES.purple,
  TONES.pink,
  TONES.orange,
  TONES.cyan,
] as const;

export const MEMORY_GROUP_SWATCHES = [
  TONES.purple,
  TONES.blue,
  TONES.green,
  TONES.amber,
  TONES.pink,
  TONES.cyan,
  TONES.red,
  TONES.orange,
] as const;
