import { haversine, type LatLng } from '../geo';
import { askOverpass } from '../overpass';
import { fetchWithTimeout } from '../routing';
import type { Candidate } from './pick';
import { reachById, terrainById, type Reach, type TerrainId } from './terrains';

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
export function forgetCandidates(): void { cache.clear(); listIndex = undefined; lists.clear(); }

/**
 * Our own lists of places, one per region, on R2 (built by tooling/offline-regions/get-lost.mjs). Asked first because public Overpass
 * was at capacity or broken often enough (2026-12-03) that Get lost failed even when asking three servers at once; Overpass is only
 * the fallback where no list covers the rider. Undefined when the app was built without a regions host.
 */
export const LISTS_INDEX_URL = process.env.EXPO_PUBLIC_REGIONS_BASE_URL ? `${process.env.EXPO_PUBLIC_REGIONS_BASE_URL}/getlost/index.json` : undefined;
const LIST_TIMEOUT_MS = 20_000;
type Box = [number, number, number, number]; // west, south, east, north
type Listed = Candidate & { terrain: string };
let listIndex: { bbox: Box; url: string }[] | undefined;
const lists = new Map<string, Listed[]>();

const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';
async function getJson(url: string, signal: AbortSignal | undefined, f: Fetcher): Promise<unknown> {
  const res = await f(url, { signal }, LIST_TIMEOUT_MS);
  if (!res.ok) throw new Error(`place list ${res.status}`);
  return res.json();
}

/** The regions an index names, each with its box and list URL; an entry that is not one is dropped. */
export function parseListIndex(json: unknown): { bbox: Box; url: string }[] {
  const regions = (json as { regions?: unknown } | null)?.regions;
  if (!Array.isArray(regions)) throw new Error('place list index without regions');
  return regions.flatMap((r: { bbox?: unknown; url?: unknown }) =>
    Array.isArray(r?.bbox) && r.bbox.length === 4 && r.bbox.every((n) => typeof n === 'number') && typeof r.url === 'string' ? [{ bbox: r.bbox as Box, url: r.url }] : []);
}

/** A region's list: rows of [id, name, lat, lng, terrain]; a malformed row is dropped. */
export function parseList(json: unknown): Listed[] {
  const places = (json as { places?: unknown } | null)?.places;
  if (!Array.isArray(places)) throw new Error('place list without places');
  return places.flatMap((p: unknown) => {
    if (!Array.isArray(p)) return [];
    const [id, name, lat, lng, terrain] = p as unknown[];
    return typeof id === 'string' && typeof name === 'string' && typeof lat === 'number' && typeof lng === 'number' && typeof terrain === 'string'
      ? [{ id, name, point: { lat, lng }, terrain }] : [];
  });
}

const inBox = (p: LatLng, [w, s, e, n]: Box) => p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n;
/** Whether any of the box is within `m` metres of `p` (its nearest point is). */
const nearBox = (p: LatLng, [w, s, e, n]: Box, m: number) => haversine(p, { lat: Math.min(Math.max(p.lat, s), n), lng: Math.min(Math.max(p.lng, w), e) }) <= m;

/**
 * The terrain's places within `radiusM` of `centre` from our lists, or undefined when no list covers `centre` or a list could not be
 * had (the caller then asks Overpass). Every region whose box comes within reach is read, so a ride across a state line has both sides.
 */
export async function fromLists(terrain: TerrainId, centre: LatLng, radiusM: number, signal: AbortSignal | undefined, f: Fetcher, indexUrl: string | undefined): Promise<Candidate[] | undefined> {
  if (!indexUrl) return undefined;
  try {
    listIndex ??= parseListIndex(await getJson(indexUrl, signal, f));
    if (!listIndex.some((r) => inBox(centre, r.bbox))) return undefined;
    const near = listIndex.filter((r) => nearBox(centre, r.bbox, radiusM));
    const all = await Promise.all(near.map(async ({ url }) => {
      const kept = lists.get(url);
      if (kept) return kept;
      const got = parseList(await getJson(url, signal, f));
      lists.set(url, got);
      return got;
    }));
    const seen = new Set<string>(); // a place near a state line is in both states' lists
    return all.flat().filter((p) => p.terrain === terrain && !seen.has(p.id) && seen.add(p.id) && haversine(centre, p.point) <= radiusM)
      .map(({ id, name, point }) => ({ id, name, point }));
  } catch (e) {
    if (isAbort(e) || signal?.aborted) throw e;
    return undefined; // the list host failed: Overpass may still answer, and its errors tell the rider honestly what went wrong
  }
}

/**
 * Every named place of the terrain around `here`: from our lists where one covers the rider, else from Overpass. Throws
 * `OverpassUnavailable` when neither gives a list (after Overpass's retries if it was only busy), and an AbortError when the caller gave
 * up. `wait` is the pause before an Overpass retry (tests pass 0); `indexUrl` is where the lists are named (tests pass their own).
 */
export async function fetchCandidates(terrain: TerrainId, here: LatLng, reach: Reach, signal?: AbortSignal, f: Fetcher = fetchWithTimeout, wait?: number, indexUrl: string | undefined = LISTS_INDEX_URL): Promise<Candidate[]> {
  const centre = coarse(here);
  const key = `${terrain}:${reach}:${centre.lat},${centre.lng}`;
  const kept = cache.get(key);
  if (kept) return kept;
  // The same reach as the Overpass question: the furthest distance plus the rounding slack.
  const listed = await fromLists(terrain, centre, (reachById(reach).maxKm + 15) * 1000, signal, f, indexUrl);
  const found = listed ?? parseCandidates(await askOverpass(overpassQuery(terrain, centre, reach), { signal, fetcher: f, wait }));
  cache.set(key, found);
  return found;
}
