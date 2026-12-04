import type { LatLng } from '@/lib/geo';
import { resolveSharedPlace, type SharedPlace } from '@/lib/sharedPlace';
import { searchPlaces } from '@/lib/placeSearch';

type Deps = {
  resolve?: (text: string) => Promise<SharedPlace | undefined>;
  search?: (words: string) => Promise<{ point: LatLng; name: string } | undefined>;
  ask: (to: LatLng, name?: string) => void;
};

const topPlace = async (words: string) => (await searchPlaces(words, { scope: 'everywhere' })).places[0];

let latest = 0;

export type ShareOutcome = { result: 'asked' | 'stale' } | { result: 'failed'; searched?: string };

/**
 * Turns shared text into the "how to get there" question: the spot itself, or the first hit of our own place search for a named place.
 * 'failed' when nothing came of it, with `searched` set to the words looked up when the link was read but our search found no place;
 * 'stale' when a newer share arrived meanwhile, which then answers instead.
 * A plain function on purpose: run inside the share effect, its answer was thrown away, because clearing the share re-ran the effect and its
 * cleanup marked the work dead before the link was even followed, so a share did nothing at all (2026-12-04).
 */
export async function openSharedPlace(text: string, deps: Deps): Promise<ShareOutcome> {
  const mine = ++latest;
  const { resolve = resolveSharedPlace, search = topPlace, ask } = deps;
  let searched: string | undefined;
  try {
    const r = text ? await resolve(text) : undefined;
    if (r && 'search' in r) searched = r.search;
    const spot = r && 'point' in r ? r : r ? await search(r.search).then((p) => (p ? { point: p.point, name: p.name } : undefined)) : undefined;
    if (mine !== latest) return { result: 'stale' };
    if (!spot) return { result: 'failed', searched };
    ask(spot.point, spot.name);
    return { result: 'asked' };
  } catch {
    return mine === latest ? { result: 'failed', searched } : { result: 'stale' };
  }
}
