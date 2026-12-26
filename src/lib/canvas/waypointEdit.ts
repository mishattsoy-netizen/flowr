/**
 * Pure point-array logic for arrow endpoint/waypoint edits.
 *
 * The invariant these functions protect: `block.points` holds only FREE points. A bound
 * endpoint is excluded from `points` and re-derived every render by resolvePoints(). Commit
 * paths that slice an endpoint off without checking whether that end was already bound
 * destroy a real waypoint instead.
 */

/**
 * The `points` array to commit when an endpoint drag lands on a bind target.
 *
 * When the end was already bound, `points` contains no endpoint to remove, so the array
 * passes through untouched. Only a previously-free end has its endpoint dropped.
 */
export function dropEndpointForBinding(
  points: [number, number][],
  end: 'start' | 'end',
  wasAlreadyBound: boolean,
): [number, number][] {
  if (wasAlreadyBound) return points;
  return end === 'start' ? points.slice(1) : points.slice(0, -1);
}

/**
 * Which entries of `block.points` get a draggable handle, as TRUE indices into that array.
 *
 * Returning indices rather than a compacted copy of the points is the whole point:
 * a drag must commit against the full array, and a compacted copy silently dropped every
 * interior point on commit. Since S4 elbow arrows route THROUGH interior waypoints
 * (mid-segment handles), elbow mode no longer hides them.
 */
export function visibleWaypointIndices(pointCount: number, pathMode: string | undefined): number[] {
  // S4: elbow routes honour interior waypoints, so in every mode all points get a handle
  // (the interior points of an elbow arrow are its draggable mid-segment bends).
  void pathMode;
  return Array.from({ length: pointCount }, (_, i) => i);
}
