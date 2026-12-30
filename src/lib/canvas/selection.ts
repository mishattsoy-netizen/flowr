/**
 * Canvas selection model (S6) — pure, unit-tested. Mirrors the Figma-like click model of the
 * Layers tree: click selects, Shift adds/toggles the object, ⌘/Ctrl deep-selects one layer.
 */

export interface SelectionBlock {
  id: string;
  groupId?: string | null;
}

export interface SelectionMods {
  /** Shift held: add/remove instead of replacing. */
  additive?: boolean;
  /** ⌘/Ctrl held: act on the single clicked layer, ignoring group membership. */
  deep?: boolean;
}

/**
 * Next selection set for a click on `id`.
 * - deep (⌘/Ctrl): Shift toggles just this layer; plain keeps a sole selection as-is, otherwise
 *   replaces the selection with just this layer (deep-select inside a group / narrow a range).
 * - additive (Shift, plain): toggles a whole group atomically when the layer belongs to one,
 *   otherwise toggles the layer itself.
 * - plain: a group member selects the whole group, or narrows to the member when the group is
 *   already fully selected; any other layer becomes the sole selection.
 */
export function selectionAfterClick(
  prev: ReadonlySet<string>,
  id: string,
  blocks: readonly SelectionBlock[],
  mods: SelectionMods = {},
): Set<string> {
  const additive = mods.additive === true;
  const deep = mods.deep === true;
  const block = blocks.find((b) => b.id === id);

  if (deep) {
    if (additive) {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    }
    if (prev.size === 1 && prev.has(id)) return new Set(prev);
    return new Set([id]);
  }

  if (additive) {
    const next = new Set(prev);
    if (block?.groupId) {
      const members = blocks.filter((b) => b.groupId === block.groupId);
      const allSelected = members.length > 0 && members.every((m) => next.has(m.id));
      for (const m of members) {
        if (allSelected) next.delete(m.id);
        else next.add(m.id);
      }
    } else if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    return next;
  }

  if (block?.groupId) {
    const members = blocks.filter((b) => b.groupId === block.groupId);
    const allSelected = prev.size > 0 && members.length > 0 && members.every((m) => prev.has(m.id));
    return allSelected ? new Set([id]) : new Set(members.map((m) => m.id));
  }

  return new Set([id]);
}

export interface LayerOrderBlock {
  id: string;
  zIndex?: number;
  parentId?: string | null;
}

/**
 * One-step "Bring Forward" / "Send Backward" for a selection (S6 keyboard z-order).
 * Per parent bucket, the span from the first to the last selected sibling is rotated past the
 * single nearest unselected neighbour in that direction, and the play reuses the same z-values
 * in the new order — so relative order is kept and no z-values are invented. Returns [] when
 * nothing can move (already at the front/back, or no selection).
 */
export function stepLayerOrder(
  blocks: readonly LayerOrderBlock[],
  selectedIds: ReadonlySet<string>,
  direction: 'forward' | 'backward',
): { id: string; zIndex: number }[] {
  const updates: { id: string; zIndex: number }[] = [];
  const parents = new Set<string | null>();
  for (const b of blocks) if (selectedIds.has(b.id)) parents.add(b.parentId ?? null);

  for (const parent of parents) {
    const sibs = blocks
      .filter((b) => (b.parentId ?? null) === parent)
      .map((b, i) => ({ b, i, z: b.zIndex ?? 0 }))
      .sort((x, y) => x.z - y.z || x.i - y.i)
      .map((x) => x.b);
    const selIdx = sibs.map((b, i) => (selectedIds.has(b.id) ? i : -1)).filter((i) => i >= 0);
    if (selIdx.length === 0) continue;
    const first = selIdx[0];
    const last = selIdx[selIdx.length - 1];

    if (direction === 'forward') {
      const neighbor = sibs[last + 1];
      if (!neighbor) continue;
      const seg = sibs.slice(first, last + 2); // [...selected span, neighbour]
      const reordered = [neighbor, ...seg.slice(0, -1)];
      const zValues = seg.map((b) => b.zIndex ?? 0);
      reordered.forEach((b, i) => updates.push({ id: b.id, zIndex: zValues[i] }));
    } else {
      const neighbor = sibs[first - 1];
      if (!neighbor) continue;
      const seg = sibs.slice(first - 1, last + 1); // [neighbour, ...selected span]
      const reordered = [...seg.slice(1), neighbor];
      const zValues = seg.map((b) => b.zIndex ?? 0);
      reordered.forEach((b, i) => updates.push({ id: b.id, zIndex: zValues[i] }));
    }
  }
  return updates;
}
