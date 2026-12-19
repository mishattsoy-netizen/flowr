import { describe, it, expect } from 'vitest';
import { dropEndpointForBinding, visibleWaypointIndices } from './waypointEdit';

describe('dropEndpointForBinding', () => {
  it('drops the free endpoint when the end was NOT already bound', () => {
    const pts: [number, number][] = [[0, 0], [50, 50], [100, 100]];
    expect(dropEndpointForBinding(pts, 'start', false)).toEqual([[50, 50], [100, 100]]);
    expect(dropEndpointForBinding(pts, 'end', false)).toEqual([[0, 0], [50, 50]]);
  });

  it('keeps every point when the end was ALREADY bound (the W1 bug)', () => {
    // Both ends bound + one waypoint: `points` holds only the waypoint. Slicing here
    // would destroy it.
    const pts: [number, number][] = [[50, 50]];
    expect(dropEndpointForBinding(pts, 'start', true)).toEqual([[50, 50]]);
    expect(dropEndpointForBinding(pts, 'end', true)).toEqual([[50, 50]]);
  });

  it('is safe on an empty array', () => {
    expect(dropEndpointForBinding([], 'start', false)).toEqual([]);
    expect(dropEndpointForBinding([], 'end', false)).toEqual([]);
  });
});

describe('visibleWaypointIndices', () => {
  it('shows every point in non-elbow modes', () => {
    expect(visibleWaypointIndices(4, 'straight')).toEqual([0, 1, 2, 3]);
    expect(visibleWaypointIndices(4, 'curved')).toEqual([0, 1, 2, 3]);
    expect(visibleWaypointIndices(4, undefined)).toEqual([0, 1, 2, 3]);
  });

  it('shows only the two ends in elbow mode, by TRUE index (the W2 bug)', () => {
    // The returned values must be indices into the full points array, not positions in a
    // compacted copy — committing against a compacted copy is what deleted interior points.
    expect(visibleWaypointIndices(5, 'elbow')).toEqual([0, 4]);
    expect(visibleWaypointIndices(3, 'elbow')).toEqual([0, 2]);
  });

  it('does not compact elbow paths that have 2 or fewer points', () => {
    expect(visibleWaypointIndices(2, 'elbow')).toEqual([0, 1]);
    expect(visibleWaypointIndices(1, 'elbow')).toEqual([0]);
    expect(visibleWaypointIndices(0, 'elbow')).toEqual([]);
  });
});
