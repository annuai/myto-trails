import { useCallback, useRef } from 'react';
import type { LatLng } from '@/lib/geo';
import { findLostPlace } from '@/lib/getLost/getLost';
import { terrainById, type Reach, type TerrainId } from '@/lib/getLost/terrains';
import { useRecentPlaces } from '@/store/recentPlaces';
import { useRideDraft } from '@/store/rideDraft';

/** What the rider reads when no place turned up. */
export const LOST_PROBLEM = { offline: 'The place list could not be reached. Check your signal and try again.', busy: 'The map servers that know these places are busy right now. Try again in a minute.', none: 'Nothing suitable turned up. Try another terrain, or go further.', nowhere: 'Waiting for your location.' } as const;

/**
 * Asks "Get lost" for a random place and makes it the ride's destination (the one "Set a destination" sets, so the map, the road and the
 * start work as they do for any place). Returns the problem to show, or undefined when a place was set. A second ask while one is running
 * cancels the first. Places already offered go in the draft's `seen`, so Randomize never repeats one.
 */
export function useGetLost(here: LatLng | undefined): { ask: (terrain: TerrainId, reach: Reach) => Promise<string | undefined>; randomize: () => Promise<string | undefined> } {
  const running = useRef<AbortController | undefined>(undefined);
  const ask = useCallback(async (terrain: TerrainId, reach: Reach): Promise<string | undefined> => {
    if (!here) return LOST_PROBLEM.nowhere;
    running.current?.abort();
    const ctl = running.current = new AbortController();
    const draft = useRideDraft.getState();
    // A different terrain or reach is a new question: what was refused for the old one may be just right for this.
    const same = draft.lost?.terrain === terrain && draft.lost.reach === reach;
    const seen = same ? draft.lost!.seen : [];
    try {
      const r = await findLostPlace({ terrain, reach, here, seen, signal: ctl.signal });
      if (!r.ok) return LOST_PROBLEM[r.why];
      useRideDraft.getState().setDest({ lat: r.place.point.lat, lng: r.place.point.lng, name: r.place.name });
      useRecentPlaces.getState().add({ name: r.place.name, detail: `Get lost · ${terrainLabel(terrain)}`, lat: r.place.point.lat, lng: r.place.point.lng, from: 'lost' });
      useRideDraft.getState().setLost({ terrain, reach, seen: [...seen, r.place.id] });
      return undefined;
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return undefined; // asked again meanwhile; that answer is the one that counts
      return LOST_PROBLEM.busy; // not a fetch failure (those come back as `offline` or `busy` above): something else went wrong, not the signal
    }
  }, [here]);
  /** Another place for the terrain and reach already chosen. */
  const randomize = useCallback(async (): Promise<string | undefined> => {
    const l = useRideDraft.getState().lost;
    return l ? ask(l.terrain, l.reach) : 'Pick a terrain first.';
  }, [ask]);
  return { ask, randomize };
}

/** "Hills" etc. for the card's second line. */
export const terrainLabel = (id: TerrainId): string => terrainById(id).label;
