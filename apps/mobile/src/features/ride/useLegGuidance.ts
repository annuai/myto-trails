import { useMemo } from 'react';
import type { LatLng } from '@/lib/geo';
import { unplacedTrail } from '@/lib/legs';
import { useLegView } from '@/store/legs';

/**
 * What the ride's legs give the live screen to guide by: the place being ridden to (with the pass-through places before it) or the line
 * being followed, never both. The objects keep their identity between fixes, so the map is not redrawn for nothing.
 */
export function useLegGuidance(plannedSlug?: string) {
  const { active, stops, progress, leg, lineStop } = useLegView();
  const fallback = active && !lineStop ? unplacedTrail(stops, progress, plannedSlug) : undefined;
  const point = leg?.target.point;
  const name = leg?.target.name;
  const target = useMemo(() => (point && name !== undefined ? { lat: point.lat, lng: point.lng, name } : undefined), [point?.lat, point?.lng, name]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed on the coordinates, not on an object rebuilt when the day changes
  const line = lineStop?.line;
  const gpx = useMemo<LatLng[] | undefined>(() => (line?.kind === 'gpx' ? line.points.map(([lat, lng]) => ({ lat, lng })) : undefined), [lineStop?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- a stored line does not change under the same place
  return {
    active, target, gpx,
    via: leg?.via.flatMap((s) => (s.point ? [s.point] : [])),
    /** The place whose line is being followed. */
    lineId: lineStop?.id,
    lineName: lineStop?.name,
    trailSlug: line?.kind === 'trail' ? line.slug : undefined,
    /** The planned trail, when its place on the day has no start to ride to: its line is followed as without legs. */
    fallback: fallback ? { id: fallback.id, slug: plannedSlug! } : undefined,
  };
}
