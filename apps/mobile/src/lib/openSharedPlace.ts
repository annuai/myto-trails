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

/**
 * Turns shared text into the "how to get there" question: the spot itself, or the first hit of our own place search for a named place.
 * 'failed' when nothing came of it; 'stale' when a newer share arrived meanwhile, which then answers instead.
 * A plain function on purpose: run inside the share effect, its answer was thrown away, because clearing the share re-ran the effect and its
 * cleanup marked the work dead before the link was even followed, so a share did nothing at all (2026-12-04).
 */
export async function openSharedPlace(text: string, deps: Deps): Promise<'asked' | 'failed' | 'stale'> {
  const mine = ++latest;
  const { resolve = resolveSharedPlace, search = topPlace, ask } = deps;
  try {
    const r = text ? await resolve(text) : undefined;
    const spot = r && 'point' in r ? r : r ? await search(r.search).then((p) => (p ? { point: p.point, name: p.name } : undefined)) : undefined;
    if (mine !== latest) return 'stale';
    if (!spot) return 'failed';
    ask(spot.point, spot.name);
    return 'asked';
  } catch {
    return mine === latest ? 'failed' : 'stale';
  }
}
