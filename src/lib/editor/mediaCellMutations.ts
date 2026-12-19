import type { EditorBlock } from '@/data/store';

/**
 * Mutations for a single media cell move.
 * Returns an array of { blockId, updates } that can be applied via updateBlockRecursive.
 */

interface CellItem {
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
  mediaCaption?: string;
}

interface CellMutation {
  blockId: string;
  updates: Partial<EditorBlock>;
}

/**
 * Compute block-level mutations for dragging a media cell from one slot to another.
 *
 * Handles four scenarios:
 * 1. Same-block reorder (shift insert) — removes from old index, inserts at new
 * 2. Same-block fill-empty slot — moves content to the empty slot
 * 3. Cross-block fill-empty slot — moves content, collapses source if < 2 items
 * 4. Cross-block insert at edge — inserts at position, collapses source if < 2 items
 */
export function calculateMediaCellMutations(
  blocks: EditorBlock[],
  sourceBlockId: string,
  cellIndex: number,
  targetBlockId: string,
  targetIndex: number,
  edge: 'left' | 'right' | null,
  isEmpty: boolean,
  items: CellItem[],
  draggedItem: CellItem,
): CellMutation[] {
  const sourceBlock = findBlockById(blocks, sourceBlockId);
  const targetBlock = findBlockById(blocks, targetBlockId);
  if (!sourceBlock || !targetBlock) return [];

  const mutations: CellMutation[] = [];
  const sourceItems = sourceBlock.mediaItems || [];

  // ── Same-block: remove-then-insert (shift reorder or fill-empty) ──
  if (sourceBlockId === targetBlockId) {
    if (isEmpty) {
      // Fill the empty cell with the dragged content; source slot becomes empty
      const nextItems = sourceItems.map((item: CellItem | undefined, i: number) => {
        if (i === cellIndex) return {};          // source slot empties
        if (i === targetIndex) return { ...draggedItem }; // target gets content
        return item;
      });
      mutations.push({ blockId: sourceBlockId, updates: { mediaItems: nextItems as CellItem[] } });
    } else {
      // Edge drop — shift reorder. Remove then insert.
      let adjustedTarget = targetIndex;
      if (cellIndex < targetIndex) adjustedTarget--; // shifted left
      const remaining = sourceItems.filter((_: CellItem | undefined, i: number) => i !== cellIndex);
      const insertPos = edge === 'left' ? adjustedTarget : adjustedTarget + 1;
      remaining.splice(insertPos, 0, { ...draggedItem });
      mutations.push({ blockId: sourceBlockId, updates: { mediaItems: remaining as CellItem[] } });
    }
    return mutations;
  }

  // ── Cross-block source: remove cell, collapse if < 2 items remain ──
  const remaining = sourceItems.filter((_: CellItem | undefined, i: number) => i !== cellIndex);
  const sourceMutation = collapseGridMutation(sourceBlock, remaining);
  mutations.push({ blockId: sourceBlockId, ...sourceMutation });

  // ── Cross-block target ──
  if (!targetBlock.mediaItems && draggedItem.mediaUrl) {
    // Single-cell target — grow into a grid; edge decides insert position
    const existing = { mediaUrl: targetBlock.mediaUrl, mediaType: targetBlock.mediaType as 'image' | 'video' | undefined, mediaCaption: targetBlock.mediaCaption || '' };
    mutations.push({
      blockId: targetBlockId,
      updates: {
        mediaItems: edge === 'left' ? [{ ...draggedItem }, existing] : [existing, { ...draggedItem }],
      },
    });
  } else if (isEmpty) {
    // Drop on an empty cell — fill it
    const targetItems = targetBlock.mediaItems || [];
    const nextItems = targetItems.map((item: CellItem | undefined, i: number) =>
      i === targetIndex ? { ...draggedItem } : item,
    );
    mutations.push({ blockId: targetBlockId, updates: { mediaItems: nextItems as CellItem[] } });
  } else {
    // Edge drop — insert at position
    const targetItems = targetBlock.mediaItems || [];
    const insertPos = edge === 'left' ? targetIndex : targetIndex + 1;
    const nextItems = [...targetItems];
    nextItems.splice(insertPos, 0, { ...draggedItem });
    mutations.push({ blockId: targetBlockId, updates: { mediaItems: nextItems as CellItem[] } });
  }

  return mutations;
}

/**
 * If remaining items < 2 and the first item has content, collapse the grid
 * back to a single-cell block (mediaUrl/mediaType/mediaCaption on the block itself).
 * Otherwise keep it as a multi-cell grid with the remaining items.
 */
function collapseGridMutation(
  block: EditorBlock,
  remaining: CellItem[],
): { updates: Partial<EditorBlock> } {
  if (remaining.length < 2 && remaining[0]?.mediaUrl) {
    return {
      updates: {
        mediaUrl: remaining[0].mediaUrl,
        mediaType: remaining[0].mediaType,
        mediaCaption: remaining[0].mediaCaption || '',
        mediaItems: undefined,
      },
    };
  }
  return { updates: { mediaItems: remaining } };
}

/** Recursively find a block by id in the flat block tree. */
function findBlockById(list: EditorBlock[], id: string): EditorBlock | undefined {
  for (const b of list) {
    if (b.id === id) return b;
    if (b.children) {
      const found = findBlockById(b.children, id);
      if (found) return found;
    }
  }
  return undefined;
}
