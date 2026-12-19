// Local bento layout persistence (UI pref only).
// Replaces the removed cloud bento-sync module: layouts live in localStorage
// per context id until the dashboard layout moves into the vault UI prefs.
import type { BentoLayoutItem, BentoLayout } from '@/components/bento/types';

const DEFAULT_ROW_HEIGHTS = [6, 6, 6, 6];
const storageKey = (contextId: string) => `bento-layout-${contextId}`;

function parseLayout(raw: string): BentoLayout | null {
  try {
    const json = JSON.parse(raw);
    if (json && !Array.isArray(json) && 'items' in json && Array.isArray(json.items)) {
      return { items: json.items as BentoLayoutItem[], rowHeights: json.rowHeights || DEFAULT_ROW_HEIGHTS };
    }
    if (Array.isArray(json)) {
      return { items: json as BentoLayoutItem[], rowHeights: DEFAULT_ROW_HEIGHTS };
    }
    return null;
  } catch {
    return null;
  }
}

export function loadBentoLayoutSync(contextId: string): BentoLayout | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(storageKey(contextId));
  return raw ? parseLayout(raw) : null;
}

export async function loadBentoLayout(contextId: string): Promise<BentoLayout | null> {
  return loadBentoLayoutSync(contextId);
}

export async function saveBentoLayout(
  contextId: string,
  items: BentoLayoutItem[],
  rowHeights: number[]
): Promise<void> {
  if (typeof window === 'undefined') return;
  localStorage.setItem(storageKey(contextId), JSON.stringify({ items, rowHeights }));
}
