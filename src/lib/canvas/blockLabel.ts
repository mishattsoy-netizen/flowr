import type { EditorBlock } from '@/data/store.types';

/**
 * Display name of a block — shared by the Layers rail and the Inspector header so the name you
 * rename in the Inspector is exactly what the layer row shows. `canvasStyleExt.name` (the
 * Inspector rename) wins; then frame titles; then trimmed text content; then the kind.
 */
export function getBlockLabel(b: EditorBlock): string {
  if (b.canvasStyleExt?.name) return b.canvasStyleExt.name;
  if (b.type === 'frame') return b.content || 'Frame';
  if (b.content) {
    const clean = b.content.replace(/<[^>]+>/g, '').trim();
    if (clean) return clean.length > 24 ? clean.slice(0, 24) + '…' : clean;
  }
  if (b.type === 'shape') {
    const kind = b.shapeKind ?? 'rect';
    return kind.charAt(0).toUpperCase() + kind.slice(1);
  }
  return b.type.charAt(0).toUpperCase() + b.type.slice(1);
}
