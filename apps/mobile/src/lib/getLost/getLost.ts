import { haversine, type LatLng } from '../geo';
import { route, type Directions } from '../routing';
import { OverpassUnavailable } from '../overpass';
import { fetchCandidates } from './candidates';
import { pickOrder, type Candidate } from './pick';
import type { Reach, TerrainId } from './terrains';

/** How many places are tried for a road before giving up: each try is one routing request. */
const TRIES = 3;
/** The road must end this close to the place. A lake or forest is an area, so its centre may be well off any road. */
const END_NEAR_M = 1000;
/** A road much longer than the straight line is a detour the rider did not ask for (a lake with no road round it). */
const MAX_DETOUR = 3;

export type Found = { id: string; name: string; /** A point on the road, where the route ends. */ point: LatLng };
export type LostResult = { ok: true; place: Found } | { ok: false; why: 'offline' | 'busy' | 'none' };

type Deps = { fetchCandidates?: typeof fetchCandidates; route?: typeof route; rng?: () => number };

/**
 * The first of `order` that a motorcycle can actually ride to: the router must find a road that ends near the place and is not a huge
 * detour. Without this a pick could be an island or a lake shore with no road, and the rider would be sent nowhere.
 */
export async function firstReachable(order: readonly Candidate[], here: LatLng, signal?: AbortSignal, go: typeof route = route): Promise<Found | undefined> {
  for (const c of order.slice(0, TRIES)) {
    let directions: Directions | undefined;
    try { directions = (await go({ stops: [here, c.point] }, signal))[0]; } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw e;
      continue; // no road to this one, or the router is busy: the next place may do
    }
    const end = directions?.line[directions.line.length - 1];
    if (!directions || !end) continue;
    if (haversine(end, c.point) > END_NEAR_M) continue;
    if (directions.totalM > MAX_DETOUR * haversine(here, c.point)) continue;
    return { id: c.id, name: c.name, point: { lat: end.lat, lng: end.lng } };
  }
  return undefined;
}

/**
 * A random, reachable place of the terrain, in the reach's distance band, that is not in `seen`. `offline` means no place server could
 * be reached (no signal); `busy` means they answered without a list (overloaded or broken), so trying again later is the thing to do; `none` means nothing suitable turned up, so another terrain or reach is the thing to try.
 */
export async function findLostPlace(req: { terrain: TerrainId; reach: Reach; here: LatLng; seen?: readonly string[]; signal?: AbortSignal }, deps: Deps = {}): Promise<LostResult> {
  let candidates: Candidate[];
  try { candidates = await (deps.fetchCandidates ?? fetchCandidates)(req.terrain, req.here, req.reach, req.signal); } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw e;
    return { ok: false, why: e instanceof OverpassUnavailable ? e.why : 'busy' };
  }
  const order = pickOrder(candidates, req.here, req.reach, req.seen, deps.rng);
  const place = await firstReachable(order, req.here, req.signal, deps.route);
  return place ? { ok: true, place } : { ok: false, why: 'none' };
}
