'use client';

import { geoOverlayPaths, geoPathData } from '@/lib/canvas/geoShapes';
import { cn } from '@/lib/utils';

/**
 * Shape glyph for any geo kind — one source for the toolbar shape button, the shape picker
 * grid, the contextual bar's shape-type menu and the layers panel icons.
 */
export function GeoIcon({ kind, className, strokeWidth = 1.6 }: { kind: string; className?: string; strokeWidth?: number }) {
  const x = 2, y = 2, w = 16, h = 16;
  const overlays = geoOverlayPaths(kind, x, y, w, h);
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden
      className={cn('shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {kind === 'ellipse' ? (
        <ellipse cx={10} cy={10} rx={8} ry={8} />
      ) : (
        <path d={geoPathData(kind, x, y, w, h, 2)} />
      )}
      {overlays.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
