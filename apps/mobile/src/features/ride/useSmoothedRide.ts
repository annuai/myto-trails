// Smooths the rider's position and heading, so the arrow and the map move steadily between GPS fixes.

import { useEffect, useMemo, useRef, useState } from 'react';
import { nowMs } from '@/lib/clock';
import type { LatLng } from '@/lib/geo';
import { glideMs, startSmoothed, stepSmoothed, type SmoothedRide } from '@/lib/rideCamera';
import { prepareTrail } from '@/lib/trailGuide';

/**
 * The rider's position and heading as the live map should show them: steadied, not raw. On a planned road the position is the nearest
 * point of it and the heading is the road's own; elsewhere the position is the fix and the heading is the direction of travel, smoothed.
 * It updates once per fix, and says how long the camera should take to glide to it (the time since the last fix).
 */
export function useSmoothedRide({ position, speedMps, course, line, accM }: { position?: LatLng; speedMps: number; /** The direction of travel worked out from the track, when there is one. */ course?: number; /** The road the rider is following, if any. */ line?: LatLng[]; /** How accurate the fix is, in metres, when the phone says: it sets how close to the road counts as on it. */ accM?: number }): SmoothedRide {
  const road = useMemo(() => (line && line.length > 1 ? prepareTrail(line) : undefined), [line]);
  const [out, setOut] = useState<SmoothedRide>({ glideMs: glideMs(undefined) });
  const state = useRef(startSmoothed);
  const lat = position?.lat, lng = position?.lng;

  useEffect(() => {
    if (lat === undefined || lng === undefined) return;
    const next = stepSmoothed(state.current, { position: { lat, lng }, speedMps, course, road, accM, now: nowMs() });
    state.current = next.state;
    setOut(next.out);
  }, [lat, lng]); // eslint-disable-line react-hooks/exhaustive-deps -- smoothed once per new fix; speed and the rest are read at that moment

  return out;
}
