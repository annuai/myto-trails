// What an upload could still give away about where the ride began and ended. Trimming hides the line, not the places beside it.

import { haversineKm } from "@moto-trails/domain";
import type { LatLon } from "@/lib/gpx/rules";
import type { Place, Side, Snapshot, View } from "./model/types";
import { buildView } from "./model/view";

/** A place this close to where a recording began or stopped can point at it. */
const NEAR_END_KM = 0.5;
/** A place this close to the visible line shows nothing the line does not (places snap to the route within the same distance). */
const ON_ROUTE_M = 50;

/** Which ends (as the rider sees them) still show the first or last recorded point. */
export function shownEnds({ source, edits }: Snapshot): Record<Side, boolean> {
  const last = source.lat.length - 1;
  const first = edits.trim.start === 0 && edits.removed[0]?.from !== 0;
  const final = edits.trim.end === last && edits.removed[edits.removed.length - 1]?.to !== last;
  return edits.reversed ? { start: final, end: first } : { start: first, end: final };
}

/** Distance from a position to the line (not just to its points: a reduced track has long straight stretches). */
function distanceToLineM(view: View, at: LatLon): number {
  const kx = Math.cos((at.lat * Math.PI) / 180) * 111_320;
  const ky = 110_540;
  let best = Infinity;
  for (let i = 0; i < view.lat.length; i++) {
    const j = Math.max(0, i - 1);
    const ax = (view.lon[j]! - at.lon) * kx;
    const ay = (view.lat[j]! - at.lat) * ky;
    const dx = (view.lon[i]! - at.lon) * kx - ax;
    const dy = (view.lat[i]! - at.lat) * ky - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/**
 * Places (a "Home" waypoint, say) within 500 m of where a recording began or stopped that are not beside the visible route.
 * Every segment's ends count, because an appended file's ends sit in the middle of the joined track.
 */
export function exposedPlaces(s: Snapshot): Place[] {
  const { source } = s;
  const ends = new Set([0, source.lat.length - 1]);
  for (const k of source.segmentStarts) {
    ends.add(k);
    if (k > 0) ends.add(k - 1);
  }
  const view = buildView(s);
  return view.places.filter(
    (p) => [...ends].some((i) => haversineKm({ lat: source.lat[i]!, lon: source.lon[i]! }, p) <= NEAR_END_KM) && distanceToLineM(view, p) > ON_ROUTE_M,
  );
}
