import type { MemoryFrontmatter } from '@/lib/vault/schemas';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import type { MemoryRecord } from '@/lib/memory/types';
import { TONES, MEMORY_GROUP_SWATCHES } from '@/lib/palette';

export const GROUP_PALETTE = [...MEMORY_GROUP_SWATCHES];

const DEFAULT_GROUP_COLORS: Record<string, string> = {
  personal: TONES.pink,
  preferences: TONES.blue,
  work: TONES.amber,
  design: TONES.purple,
  health: TONES.green,
  development: TONES.cyan,
  other: TONES.gray,
};

/** Stable colour for a group: defaults first, then custom order / palette fallback. */
export function groupColor(name: string, groups: MemoryGroupDef[] = []): string {
  const key = name.trim().toLowerCase();
  const idx = groups.findIndex((g) => g.name.toLowerCase() === key);
  const customIndex = groups.slice(0, Math.max(0, idx)).filter((g) => !DEFAULT_GROUP_COLORS[g.name.toLowerCase()]).length;
  if (idx >= 0) {
    const preset = DEFAULT_GROUP_COLORS[key];
    if (preset) return preset;
    return GROUP_PALETTE[customIndex % GROUP_PALETTE.length];
  }
  if (DEFAULT_GROUP_COLORS[key]) return DEFAULT_GROUP_COLORS[key];
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) % 997;
  return GROUP_PALETTE[hash % GROUP_PALETTE.length];
}

export type PriorityUi = 'low' | 'normal' | 'high';

export function priorityUi(p: MemoryRecord['priority'] | MemoryFrontmatter['priority']): PriorityUi {
  if (p === 'high' || p === 'core') return 'high';
  if (p === 'low') return 'low';
  return 'normal';
}

export function priorityMeta(p: MemoryRecord['priority']): {
  value: PriorityUi;
  label: string;
  className: string;
  dotClass: string;
} {
  const value = priorityUi(p);
  if (value === 'high') return { value, label: 'High', className: 'bg-[var(--tone-red-soft)] text-red-400', dotClass: 'bg-red-400' };
  if (value === 'low') return { value, label: 'Low', className: 'bg-[var(--tone-blue-soft)] text-blue-400', dotClass: 'bg-blue-400' };
  return { value, label: 'Medium', className: 'bg-[var(--tone-amber-soft)] text-amber-400', dotClass: 'bg-amber-400' };
}

export function memoryPercent(tokens: number, limit: number): number {
  const total = Math.max(1, limit);
  return Math.max(0, Math.min(100, Math.round((tokens / total) * 100)));
}

/** Local calendar date (YYYY-MM-DD) for an existing ISO timestamp. */
export function endDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Start-of-day ISO timestamp for a date input value (local timezone). */
export function startDateIsoFromInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString();
}

/** Date object for a date input value, for the custom calendar. */
export function dateFromInputValue(value: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

/** End-of-day ISO timestamp for a date input value (local timezone). */
export function endDateIsoFromInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1, 23, 59, 59, 999);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString();
}

export function todayInput(): string {
  return endDateInputValue(new Date().toISOString());
}

export function formatMemoryDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** Short label for a temporary memory badge, e.g. "Ends Dec 28" / "Ended Dec 20". */
export function expiryLabel(m: MemoryRecord): { text: string; ended: boolean } | null {
  if (!m.lifecycle?.temporary) return null;
  if (!m.lifecycle.active_until) return { text: 'Temporary', ended: false };
  const t = Date.parse(m.lifecycle.active_until);
  const date = formatMemoryDate(m.lifecycle.active_until);
  if (!Number.isFinite(t)) return { text: 'Temporary', ended: false };
  return { text: t <= Date.now() ? `Ended ${date}` : `Ends ${date}`, ended: t <= Date.now() };
}