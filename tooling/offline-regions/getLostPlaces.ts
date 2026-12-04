// Pure part of the Get lost place lists: which terrain an OpenStreetMap feature is, by the same Overpass filters the app asks with
// (apps/mobile/src/lib/getLost/terrains.ts), and which regions' lists it goes in. The I/O is in get-lost.mjs.

/** One place in a list: [id, name, lat, lng, terrain]. Arrays, not objects, keep a big state's list small. `id` is Overpass's `type/number`. */
export type ListRow = [string, string, number, number, string];
type Condition = { key: string; op: 'has' | '=' | '~'; value?: string };
type Terrain = { id: string; filters: string[] };
type Region = { id: string; bbox: [number, number, number, number] };

/** `["natural"="water"]["water"~"^(lake|reservoir)$"]["name"]` as conditions that must all hold. */
export function parseFilter(filter: string): Condition[] {
  const out: Condition[] = [];
  for (const m of filter.matchAll(/\["([^"]+)"(?:(=|~)"([^"]*)")?\]/g)) {
    out.push(m[2] ? { key: m[1]!, op: m[2] as '=' | '~', value: m[3] } : { key: m[1]!, op: 'has' });
  }
  if (!out.length) throw new Error(`Unreadable terrain filter: ${filter}`);
  return out;
}

export function matchesFilter(tags: Record<string, unknown>, filter: string): boolean {
  return parseFilter(filter).every(({ key, op, value }) => {
    const v = tags[key];
    if (typeof v !== 'string') return false;
    return op === 'has' || (op === '=' ? v === value : new RegExp(value!).test(v));
  });
}

/** osmium tags-filter expressions that keep every candidate: the first `key=value` of each filter (the rest is checked in matchesFilter). */
export function osmiumExpressions(terrains: readonly Terrain[]): string[] {
  const set = new Set<string>();
  for (const t of terrains) for (const f of t.filters) {
    const c = parseFilter(f).find((x) => x.op === '=') ?? parseFilter(f)[0]!;
    set.add(c.op === '=' ? `nwr/${c.key}=${c.value}` : `nwr/${c.key}`);
  }
  return [...set];
}

type Geometry = { type: string; coordinates: unknown };
/**
 * Where a feature is placed. A line (a river) at its middle vertex, because the centre of a winding river's bounding box can be kilometres
 * off the water; an area at the centre of its bounding box, as Overpass's `out center` does.
 */
export function placeOf(g: Geometry): { lat: number; lng: number } | null {
  const pts: number[][] = [];
  const walk = (c: unknown): void => { if (Array.isArray(c) && typeof c[0] === 'number') pts.push(c as number[]); else if (Array.isArray(c)) c.forEach(walk); };
  walk(g.coordinates);
  if (!pts.length) return null;
  if (g.type === 'Point' || g.type === 'LineString' || g.type === 'MultiLineString') {
    const [lng, lat] = pts[Math.floor(pts.length / 2)]!;
    return { lat: lat!, lng: lng! };
  }
  const xs = pts.map((p) => p[0]!), ys = pts.map((p) => p[1]!);
  return { lat: (Math.min(...ys) + Math.max(...ys)) / 2, lng: (Math.min(...xs) + Math.max(...xs)) / 2 };
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4; // about 11 m: the router only needs to get near

/**
 * Rows of every region from osmium geojsonseq features (exported with `--attributes type,id`). A place near a border goes in every region
 * whose box holds it. A river is mapped as many same-named pieces, so one place per name per terrain per 0.1 degrees (about 10 km) is
 * kept: otherwise one long river would be most of the River list.
 */
export function buildLists(features: Iterable<{ properties?: Record<string, unknown>; geometry?: Geometry | null }>, regions: readonly Region[], terrains: readonly Terrain[]): Map<string, ListRow[]> {
  const lists = new Map<string, ListRow[]>(regions.map((r) => [r.id, []]));
  const seen = new Set<string>();
  for (const f of features) {
    const tags = f.properties ?? {};
    const name = typeof tags.name === 'string' ? tags.name.trim() : '';
    const type = tags['@type'], id = tags['@id'];
    if (!name || !f.geometry || typeof type !== 'string' || id === undefined) continue;
    const at = placeOf(f.geometry);
    if (!at) continue;
    for (const t of terrains) {
      if (!t.filters.some((flt) => matchesFilter(tags, flt))) continue;
      const key = `${t.id}|${name}|${Math.round(at.lat * 10)},${Math.round(at.lng * 10)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const row: ListRow = [`${type}/${id}`, name, r4(at.lat), r4(at.lng), t.id];
      for (const r of regions) {
        const [w, s, e, n] = r.bbox;
        if (at.lng >= w && at.lng <= e && at.lat >= s && at.lat <= n) lists.get(r.id)!.push(row);
      }
    }
  }
  return lists;
}
