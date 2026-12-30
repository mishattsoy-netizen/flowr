/**
 * Layers tree pure helpers (S5) — selection ranges and ancestor reveal, unit-tested without React.
 */

export interface LayerRowRef {
  /** DOM row key: block id, or `group-<groupId>` for a group row. */
  key: string;
  /** Selectable block ids the row represents (1 for a block, N for a group row). */
  ids: string[];
}

/**
 * Shift-click range: every selectable block id from `fromKey` to `toKey` in the visible row order
 * (inclusive, either direction), deduped and order-preserving. Unknown anchors → just the target
 * row's ids (or nothing).
 */
export function rangeLayerRowIds(rows: readonly LayerRowRef[], fromKey: string, toKey: string): string[] {
  const from = rows.findIndex((r) => r.key === fromKey);
  const to = rows.findIndex((r) => r.key === toKey);
  if (to === -1) return [];
  if (from === -1) return [...new Set(rows[to].ids)];
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = start; i <= end; i++) {
    for (const id of rows[i].ids) {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

/** Ancestor frame ids of a block, nearest first (used to expand the tree when selection comes from the canvas). */
export function ancestorFrameIds(
  blockId: string,
  blocks: ReadonlyArray<{ id: string; parentId?: string | null }>,
): string[] {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const out: string[] = [];
  let cur = byId.get(blockId);
  let guard = 0;
  while (cur?.parentId && guard++ < 64) {
    const parent = byId.get(cur.parentId);
    if (!parent || parent.id === blockId || out.includes(parent.id)) break;
    out.push(parent.id);
    cur = parent;
  }
  return out;
}
