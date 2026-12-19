"use client";
import React from 'react';
import type { ArrowPaths } from '@/lib/geometry/arrowPath';
import { arrowheadStrokeWidth } from '@/lib/geometry/arrowheads';

/** Shaft attributes. `data-*` is spelled out because React's SVGProps has no index signature
 *  for it, and the placed arrow relies on those attributes for imperative drag updates. */
export type ArrowLineProps = React.SVGProps<SVGPathElement> & { [key: `data-${string}`]: string | undefined };

interface ArrowGlyphProps {
  paths: ArrowPaths;
  stroke: string;
  strokeWidth: number;
  dasharray?: string;
  opacity?: number;
  strokeOpacity?: number;
  /** Extra attributes for the shaft path. The placed arrow attaches ids/data here for the
   *  imperative drag code; the preview passes none, so it can never be matched by those
   *  lookups. */
  lineProps?: ArrowLineProps;
  startHeadId?: string;
  endHeadId?: string;
}

/**
 * The visual definition of an arrow: shaft + both heads, built from ArrowPaths.
 *
 * Both the placed arrow (VectorPath) and the in-progress preview (FlowPreview) render
 * through this component, so there is exactly one definition of what an arrow looks like.
 * Two separate renderers is what made the preview the wrong colour, thickness and shape.
 */
export function ArrowGlyph({
  paths,
  stroke,
  strokeWidth,
  dasharray,
  opacity = 1,
  strokeOpacity = 1,
  lineProps,
  startHeadId,
  endHeadId,
}: ArrowGlyphProps) {
  const headStrokeWidth = arrowheadStrokeWidth(strokeWidth);

  return (
    <>
      <path
        d={paths.line}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dasharray}
        strokeOpacity={strokeOpacity}
        opacity={opacity}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ pointerEvents: 'none', transition: 'stroke 0.2s, stroke-width 0.2s' }}
        {...lineProps}
      />
      {/* Heads are their own filled/stroked paths rather than SVG markers, positioned from a
          stable direction vector — see arrowheads.ts. */}
      {paths.startHead && (
        <path
          d={paths.startHead.d}
          fill={paths.startHead.fill === 'stroke' ? stroke : 'none'}
          stroke={stroke}
          strokeWidth={headStrokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={opacity}
          style={{ pointerEvents: 'none' }}
          data-arrowhead-start={startHeadId}
        />
      )}
      {paths.endHead && (
        <path
          d={paths.endHead.d}
          fill={paths.endHead.fill === 'stroke' ? stroke : 'none'}
          stroke={stroke}
          strokeWidth={headStrokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={opacity}
          style={{ pointerEvents: 'none' }}
          data-arrowhead-end={endHeadId}
        />
      )}
    </>
  );
}
