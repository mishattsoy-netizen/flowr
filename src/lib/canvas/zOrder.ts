import type { EditorBlock } from '@/data/store.types';

/**
 * The z-index a newly created block should get: one above the current highest on the canvas.
 * New elements land on top, matching every drawing tool's convention (and matching bring-front's
 * existing Math.max(...) + 1 pattern, generalized here for creation).
 */
export function nextZIndex(existing: Pick<EditorBlock, 'zIndex'>[]): number {
  const max = existing.reduce((m, b) => Math.max(m, b.zIndex ?? 0), 0);
  return max + 1;
}

/**
 * Move a whole selection one step forward/backward in z-order, computed from ONE snapshot.
 *
 * Swapping one id with its nearest z-order neighbour, once per selected id in a loop, is wrong:
 * the caller's block list is a render-time snapshot that does not update between iterations, so
 * an earlier iteration's write is invisible to a later one. Concretely, with back(1)/mid(5)/
 * front(9) and mid+front selected, the loop swaps mid past front, then sees front still at 9 in
 * the stale snapshot and no-ops — leaving front (which the user asked to move FORWARD) behind
 * mid. This function computes every swap from a single sorted array instead.
 *
 * Semantics match Illustrator/Photoshop: the selection moves past the nearest unselected block,
 * selected blocks never cross each other, and a selection already jammed against the front/back
 * is a no-op (empty array). Only blocks whose zIndex actually changes are returned.
 *
 * Ties: two blocks sharing a zIndex swap positions but not values, so nothing is emitted — no
 * crash, no loop, but such a pair cannot be reordered relative to each other. `duplicateBlocks`
 * used to create these ties; it now assigns clones fresh values, so only canvases duplicated
 * before that fix can still be stuck. Deliberately not renormalizing every zIndex here — that
 * would rewrite blocks the user did not touch.
 */
export function moveSelectionInZOrder(
  blocks: EditorBlock[],
  selectedIds: string[],
  direction: 'forward' | 'backward',
): { id: string; zIndex: number }[] {
  const sorted = [...blocks].sort(byZIndexAscending);
  // The value multiset is invariant: we permute which id holds which slot, never invent values.
  const zValues = sorted.map(b => b.zIndex ?? 0);
  const selected = new Set(selectedIds);
  const order = sorted.map(b => b.id);
  const isSelected = order.map(id => selected.has(id));

  if (direction === 'forward') {
    // Walk backwards so a selected block that moves up lands in an already-passed slot and
    // cannot be moved twice in one step.
    for (let i = order.length - 2; i >= 0; i--) {
      if (isSelected[i] && !isSelected[i + 1]) {
        [order[i], order[i + 1]] = [order[i + 1], order[i]];
        [isSelected[i], isSelected[i + 1]] = [isSelected[i + 1], isSelected[i]];
      }
    }
  } else {
    for (let i = 1; i < order.length; i++) {
      if (isSelected[i] && !isSelected[i - 1]) {
        [order[i], order[i - 1]] = [order[i - 1], order[i]];
        [isSelected[i], isSelected[i - 1]] = [isSelected[i - 1], isSelected[i]];
      }
    }
  }

  const originalZ = new Map(sorted.map(b => [b.id, b.zIndex ?? 0]));
  const updates: { id: string; zIndex: number }[] = [];
  order.forEach((id, slot) => {
    if (originalZ.get(id) !== zValues[slot]) updates.push({ id, zIndex: zValues[slot] });
  });
  return updates;
}

/** Array.prototype.sort comparator: lowest zIndex first, so later render = painted on top. */
export function byZIndexAscending(a: Pick<EditorBlock, 'zIndex'>, b: Pick<EditorBlock, 'zIndex'>): number {
  return (a.zIndex ?? 0) - (b.zIndex ?? 0);
}
