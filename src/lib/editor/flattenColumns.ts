import type { EditorBlock } from '@/data/store.types';

/**
 * Columns were removed as a block type (see
 * docs/superpowers/specs/2026-07-25-remove-columns-unified-media-design.md).
 * Existing notes may still have persisted 'columns'/'column' blocks from
 * before the removal — this walks the tree once at hydration and unwraps
 * each columns block into its columns' children, left to right, in place.
 * Recurses so nested columns-in-columns and columns nested under other
 * container blocks (lists, etc.) all flatten too. Content is never lost —
 * only the two wrapper levels are dropped.
 */
export function flattenColumns(blocks: EditorBlock[]): EditorBlock[] {
  const result: EditorBlock[] = [];
  for (const block of blocks) {
    const type = block.type as string;
    if (type === 'columns') {
      const columnChildren = (block.children ?? []).flatMap(col => col.children ?? []);
      result.push(...flattenColumns(columnChildren));
      continue;
    }
    if (block.children && block.children.length > 0) {
      result.push({ ...block, children: flattenColumns(block.children) });
    } else {
      result.push(block);
    }
  }
  return result;
}
