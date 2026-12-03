import { APP_HEADERS } from '../appHeaders';
import type { LatLng } from '../geo';
import { fetchWithTimeout } from '../routing';
import type { Candidate } from './pick';
import { reachById, terrainById, type Reach, type TerrainId } from './terrains';

/** Overpass, the free OpenStreetMap query service (no key). Two public servers, so one being busy does not end the search. */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
/** Overpass answers a wide query slowly; this is longer than a routing request's timeout. */
const TIMEOUT_MS = 25_000;
/** At most this many places are asked for; plenty to choose from, and it keeps the answer small. */
const LIMIT = 150;

/**
 * Where the question is centred: the rider's position rounded to 0.1 degrees (about 10 km). The query only needs the area, and a
 * third-party server has no business knowing the exact spot a rider stands on.
 */
export function coarse(p: LatLng): LatLng {
  const r = (n: number) => Math.round(n * 10) / 10;
  return { lat: r(p.lat), lng: r(p.lng) };
}

/** The Overpass question: named places of the terrain within the reach's furthest distance (plus the rounding slack) of `centre`. */
export function overpassQuery(terrain: TerrainId, centre: LatLng, reach: Reach): string {
  const radiusM = Math.round((reachById(reach).maxKm + 15) * 1000);
  const around = `(around:${radiusM},${centre.lat},${centre.lng})`;
  const parts = terrainById(terrain).filters.map((f) => `nwr${f}${around};`).join('');
  return `[out:json][timeout:20];(${parts});out center ${LIMIT};`;
}

type Element = { type?: string; id?: number; lat?: number; lon?: number; center?: { lat?: number; lon?: number }; tags?: Record<string, string> };

/** Places from an Overpass answer. A way or relation is placed at its `center`. Unnamed, unplaced and repeated results are dropped. */
export function parseCandidates(json: unknown): Candidate[] {
  const elements = (json as { elements?: Element[] } | null)?.elements ?? [];
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const e of elements) {
    const name = e.tags?.name?.trim();
    const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
    if (!name || !e.type || e.id === undefined || typeof lat !== 'number' || typeof lng !== 'number') continue;
    const id = `${e.type}/${e.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, point: { lat, lng } });
  }
  return out;
}

type Fetcher = typeof fetchWithTimeout;
/** Answers already fetched this session, so "Randomize" asks the server nothing more (it keeps well inside Overpass's fair-use limits). */
const cache = new Map<string, Candidate[]>();
/** Empties the session's answers (tests). */
export function forgetCandidates(): void { cache.clear(); }

/** Every named place of the terrain around `here`. Throws when no Overpass server answers; an AbortError when the caller gave up. */
export async function fetchCandidates(terrain: TerrainId, here: LatLng, reach: Reach, signal?: AbortSignal, f: Fetcher = fetchWithTimeout): Promise<Candidate[]> {
  const centre = coarse(here);
  const key = `${terrain}:${reach}:${centre.lat},${centre.lng}`;
  const kept = cache.get(key);
  if (kept) return kept;
  const body = `data=${encodeURIComponent(overpassQuery(terrain, centre, reach))}`;
  let last: unknown;
  for (const url of OVERPASS) {
    try {
      const res = await f(url, { method: 'POST', signal, headers: { ...APP_HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' }, body }, TIMEOUT_MS);
      if (!res.ok) throw new Error(`overpass ${res.status}`);
      const found = parseCandidates(await res.json());
      cache.set(key, found);
      return found;
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw e;
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error('overpass failed');
}
