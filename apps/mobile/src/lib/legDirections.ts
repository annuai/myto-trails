// The road for each leg of a day, fetched while there is a signal and offered when there is none.

import { MAX_LEGS, useLegDirections } from '@/store/legDirections';
import { routePrefs } from '@/store/routePrefs';
import { haversine, type LatLng } from './geo';
import type { LegStop } from './legs';
import { nearestOnLine } from './routeFollow';
import { whenHydrated } from './whenHydrated';
import { fetchDirections, type Directions } from './turnByTurn';

/** A kept road ending this close to a place leads to it. */
const SAME_END_M = 150;
/** A kept road passing this close to the rider serves from here: no need for another. */
const ON_ROAD_M = 500;
/** Places this close need no road. */
const NO_ROAD_M = 200;

export type LegRoad = { from: LatLng; via: LatLng[]; to: LatLng };

/** The roads of a day in order: destination to destination through the pass-through places, then any pass-through places at the end one by one. */
export function legsOf(stops: LegStop[]): LegRoad[] {
  const out: LegRoad[] = [];
  let from: LatLng | undefined;
  let via: LatLng[] = [];
  const leg = (to: LatLng, through: LatLng[]) => { if (from) out.push({ from, via: through, to }); from = to; };
  for (const s of stops) {
    if (!s.point) continue;
    if (s.via) via.push(s.point);
    else { leg(s.point, via); via = []; }
  }
  for (const p of via) leg(p, []);
  return out;
}

// About 10 m: the same places give the same key however the numbers were rounded on the way.
const coord = (p: LatLng) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
/** A leg's key: where its places are, so a copied or re-added day finds its roads again. */
export const legKey = (from: LatLng, via: LatLng[], to: LatLng): string => [from, ...via, to].map(coord).join(';');

/** A kept road to `to`: the one passing nearest `here`, as a new object so following it starts afresh. */
export function fallbackFor(to: LatLng, here?: LatLng): Directions | undefined {
  let best: Directions | undefined, bestM = Infinity;
  for (const { directions: d } of useLegDirections.getState().legs) {
    const end = d.line[d.line.length - 1];
    if (!end || haversine(end, to) > SAME_END_M) continue;
    const m = here ? nearestOnLine(d.line, here)?.distM ?? Infinity : 0;
    if (!best || m < bestM) { best = d; bestM = m; }
  }
  return best && { ...best };
}

const asking = new Set<string>();
const hydrated = () => new Promise<void>((resolve) => { whenHydrated([useLegDirections], resolve); });

/** Fetches one road unless it is kept already or on its way. A failure is left for the next time. */
async function keep({ from, via, to }: LegRoad): Promise<void> {
  const key = legKey(from, via, to);
  if (asking.has(key) || useLegDirections.getState().legs.some((l) => l.key === key) || (!via.length && haversine(from, to) < NO_ROAD_M)) return;
  asking.add(key);
  try { useLegDirections.getState().add(key, await fetchDirections(from, to, { via, prefs: routePrefs() })); } catch { /* no signal: guidance falls back to bearing and distance */ }
  finally { asking.delete(key); }
}

/** Keeps the roads between a day's places. One at a time: the free road service is not to be hit with a burst. */
export async function cacheDay(stops: LegStop[]): Promise<void> {
  // Written before the kept roads are read, a new one would replace them all.
  await hydrated();
  // Only as many as are kept, or the later ones would push the first legs out.
  for (const leg of legsOf(stops).slice(0, MAX_LEGS)) await keep(leg);
}

/** Keeps the road from where the rider is to the place now being ridden to, unless a kept one already passes by. */
export async function cacheLeg(here: LatLng, via: { point?: LatLng }[], target: { point?: LatLng }): Promise<void> {
  const to = target.point;
  if (!to) return;
  await hydrated();
  const kept = fallbackFor(to, here);
  if (kept && (nearestOnLine(kept.line, here)?.distM ?? Infinity) <= ON_ROAD_M) return;
  await keep({ from: here, via: via.flatMap((s) => (s.point ? [s.point] : [])), to });
}
