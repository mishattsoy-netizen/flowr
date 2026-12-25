/**
 * Settings search: every page declares the labels of the controls it contains
 * (`terms`), so typing "zoom", "dark", "budget" or "key" lands on the right page.
 * All query words must match (substring, case-insensitive); matched terms are
 * returned as hints shown under the page name.
 */

export interface SearchableNavItem {
  id: string;
  label: string;
  terms: string[];
}

export interface NavGroup<T> {
  label: string;
  items: T[];
}

export type SearchHit<T> = T & { hints: string[] };

export function searchNav<T extends SearchableNavItem>(
  groups: NavGroup<T>[],
  query: string,
): NavGroup<SearchHit<T>>[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return groups.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, hints: [] })) }));
  }
  const out: NavGroup<SearchHit<T>>[] = [];
  for (const g of groups) {
    const items: SearchHit<T>[] = [];
    for (const item of g.items) {
      const haystack = `${item.label} ${item.terms.join(" ")}`.toLowerCase();
      if (!tokens.every((t) => haystack.includes(t))) continue;
      // Prefer exact term hits for the hint line (falls back to label hit).
      const hints = item.terms
        .filter((term) => tokens.some((t) => term.toLowerCase().includes(t)))
        .slice(0, 2);
      items.push({ ...item, hints });
    }
    if (items.length > 0) out.push({ ...g, items });
  }
  return out;
}

/** Flat list of hits in display order (used for Arrow/Enter keyboard navigation). */
export function flattenHits<T>(groups: NavGroup<SearchHit<T>>[]): SearchHit<T>[] {
  return groups.flatMap((g) => g.items);
}
