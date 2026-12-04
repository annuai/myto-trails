import type { LatLng } from '@/lib/geo';
import { resolveSharedPlace, type SharedPlace } from '@/lib/sharedPlace';
import { searchPlaces } from '@/lib/placeSearch';

type Deps = {
  resolve?: (text: string) => Promise<SharedPlace | undefined>;
  search?: (words: string) => Promise<{ point: LatLng; name: string } | undefined>;
  ask: (to: LatLng, name?: string) => void;
};

const topPlace = async (words: string) => (await searchPlaces(words, { scope: 'everywhere' })).places[0];

const POSTCODE = /\b\d{5,6}\b/;

/**
 * The searches to try for shared words, most exact first: each drops the most specific part ("Ravi Farmhouse, Manchanabele, Karnataka 562128"
 * → "Manchanabele, Karnataka 562128" → … → "562128"). A step wider than the first keeps a postcode or three parts, so it never lands on a
 * whole state or country, hundreds of km from the place. Places missing from OpenStreetMap still reach their village or postcode area.
 */
export function searchSteps(words: string): string[] {
  const parts = words.split(',').map((p) => p.trim()).filter(Boolean);
  const steps = parts.map((_, i) => parts.slice(i).join(', ')).filter((s, i) => i === 0 || POSTCODE.test(s) || parts.length - i >= 3);
  const postcode = POSTCODE.exec(words)?.[0];
  if (postcode && !steps.includes(postcode)) steps.push(postcode);
  return steps.length ? steps : [words];
}

let latest = 0;

/** The first step that finds a place. Past the first it is the area, so the name says the spot is near it, not at it. */
async function searchDown(words: string, search: NonNullable<Deps['search']>): Promise<{ point: LatLng; name: string } | undefined> {
  const steps = searchSteps(words);
  for (const [i, step] of steps.entries()) {
    const hit = await search(step);
    if (hit) return { point: hit.point, name: i === 0 ? hit.name : `${words.split(',')[0].trim()} (near ${hit.name})` };
  }
  return undefined;
}

export type ShareOutcome = { result: 'asked' | 'stale' } | { result: 'failed'; searched?: string };

/**
 * Turns shared text into the "how to get there" question: the spot itself, or the first hit of our own place search for a named place
 * (widening step by step to its village or postcode area when the place itself is not found).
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
    const spot = r && 'point' in r ? r : r ? await searchDown(r.search, search) : undefined;
    if (mine !== latest) return { result: 'stale' };
    if (!spot) return { result: 'failed', searched };
    ask(spot.point, spot.name);
    return { result: 'asked' };
  } catch {
    return mine === latest ? { result: 'failed', searched } : { result: 'stale' };
  }
}
