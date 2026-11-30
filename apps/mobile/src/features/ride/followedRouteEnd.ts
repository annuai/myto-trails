import type { LatLng } from '@/lib/geo';
import type { TripLine } from '@/lib/tripStops';
import { legView } from '@/store/legs';
import { useTrailStore } from '@/store/trails';

/** The last point of a trail saved on the phone. */
const trailEnd = (slug: string | undefined): LatLng | undefined => {
  const end = slug ? useTrailStore.getState().offline[slug]?.route?.line.at(-1) : undefined;
  return end ? { lat: end[1], lng: end[0] } : undefined;
};

/** Where a place's line ends: a GPX track's last point ([lat, lng]), or a saved trail's. Undefined when it has none, or the trail is not saved. */
export function lineEnd(stop: { line?: TripLine }): LatLng | undefined {
  const line = stop.line;
  if (line?.kind !== 'gpx') return trailEnd(line?.slug);
  const end = line.points.at(-1);
  return end ? { lat: end[0], lng: end[1] } : undefined;
}

/**
 * Where the route being ridden ends. On a ride with legs, the day's last place, or the end of its line when it carries one (its own point
 * is the line's start). Else the end of the trail being followed. A trail's line counts only when saved on the phone.
 */
export function followedRouteEnd(): LatLng | undefined {
  const legs = legView();
  if (!legs.active) return trailEnd(useTrailStore.getState().nextTrip?.slug);
  const last = legs.stops.filter((s) => s.point && !s.via).at(-1);
  return last?.line ? lineEnd(last) : last?.point;
}
