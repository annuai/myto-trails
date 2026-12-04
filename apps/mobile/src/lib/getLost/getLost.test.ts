import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LatLng } from '../geo';
import type { Directions } from '../routing';
import { OVERPASS, OverpassUnavailable as PlacesUnavailable } from '../overpass';
import { coarse, fetchCandidates, forgetCandidates, overpassQuery, parseCandidates, parseList } from './candidates';
import { findLostPlace, firstReachable } from './getLost';
import { pickOrder, shuffled, type Candidate } from './pick';

const here: LatLng = { lat: 12.97, lng: 77.59 };
/** A point `km` north of here. */
const north = (km: number): LatLng => ({ lat: here.lat + km / 111.2, lng: here.lng });
const cand = (id: string, km: number, name = id): Candidate => ({ id, name, point: north(km) });
/** A route whose line runs from here to `end`, `m` metres long. */
const dirs = (end: LatLng, m: number): Directions[] => [{ line: [here, end], steps: [], totalM: m, etaMin: 60 }];

describe('pickOrder', () => {
  it('keeps only places inside the reach band', () => {
    const order = pickOrder([cand('a', 10), cand('b', 60), cand('c', 100), cand('d', 200)], here, 'half');
    expect(order.map((c) => c.id).sort()).toEqual(['b', 'c']);
  });
  it('never offers a place already seen', () => {
    expect(pickOrder([cand('a', 60), cand('b', 70)], here, 'half', ['a']).map((c) => c.id)).toEqual(['b']);
  });
  it('is random but repeatable for a fixed random source, and keeps every place', () => {
    const all = [cand('a', 60), cand('b', 70), cand('c', 80), cand('d', 90)];
    const seq = () => { let i = 0; const v = [0.1, 0.9, 0.5]; return () => v[i++ % v.length]!; };
    expect(shuffled(all, seq()).map((c) => c.id)).toEqual(shuffled(all, seq()).map((c) => c.id));
    expect(pickOrder(all, here, 'half').map((c) => c.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('Overpass', () => {
  it('rounds the position it sends to about 10 km', () => {
    expect(coarse({ lat: 12.9716, lng: 77.5946 })).toEqual({ lat: 13, lng: 77.6 });
    expect(overpassQuery('hills', coarse(here), 'half')).toContain('around:135000,13,77.6');
    expect(overpassQuery('hills', coarse(here), 'half')).not.toContain('12.97');
  });
  it('asks for every tag of the terrain, named places only', () => {
    const q = overpassQuery('forest', here, 'near');
    expect(q).toContain('"landuse"="forest"');
    expect(q).toContain('"natural"="wood"');
    expect(q.match(/\["name"\]/g)!.length).toBe(3); // every selector carries its own name filter
  });
  it('reads nodes and the centre of ways, dropping unnamed and repeated results', () => {
    const got = parseCandidates({ elements: [
      { type: 'node', id: 1, lat: 12, lon: 77, tags: { name: 'Peak' } },
      { type: 'way', id: 2, center: { lat: 13, lon: 78 }, tags: { name: 'Lake' } },
      { type: 'node', id: 3, lat: 1, lon: 1, tags: {} },
      { type: 'node', id: 1, lat: 12, lon: 77, tags: { name: 'Peak' } },
      { type: 'relation', id: 4, tags: { name: 'No place' } },
    ] });
    expect(got).toEqual([{ id: 'node/1', name: 'Peak', point: { lat: 12, lng: 77 } }, { id: 'way/2', name: 'Lake', point: { lat: 13, lng: 78 } }]);
    expect(parseCandidates(null)).toEqual([]);
  });
  describe('fetching', () => {
    beforeEach(forgetCandidates);
    const ok = (elements: unknown[]) => ({ ok: true, json: async () => ({ elements }) }) as Response;
    const busy = { ok: false, status: 502 } as Response;
    const html = { ok: true, json: async () => { throw new SyntaxError('Unexpected token <'); } } as unknown as Response;
    const list = ok([{ type: 'node', id: 1, lat: 1, lon: 1, tags: { name: 'X' } }]);
    it('asks every server at once and takes the list from the one that has it', async () => {
      const f = vi.fn().mockResolvedValueOnce(busy).mockResolvedValueOnce(html).mockResolvedValueOnce(list);
      expect((await fetchCandidates('hills', here, 'half', undefined, f, 0)).map((c) => c.name)).toEqual(['X']);
      expect(f).toHaveBeenCalledTimes(OVERPASS.length);
    });
    // The bug of 2026-12-03: the main server "at capacity" and the backup answering an HTML error page were reported as no signal.
    it('says busy, not offline, when servers answer without a list, after two more rounds', async () => {
      const f = vi.fn().mockResolvedValue(busy);
      const e = await fetchCandidates('hills', here, 'near', undefined, f, 0).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(PlacesUnavailable);
      expect((e as PlacesUnavailable).why).toBe('busy');
      expect(f).toHaveBeenCalledTimes(OVERPASS.length * 3);
    });
    it('counts a slow server as busy and an unreachable one as offline, without retrying when nothing was reached', async () => {
      const slow = vi.fn().mockRejectedValue(new Error('routing timed out'));
      expect(((await fetchCandidates('hills', here, 'near', undefined, slow, 0).catch((x: unknown) => x)) as PlacesUnavailable).why).toBe('busy');
      expect(slow).toHaveBeenCalledTimes(OVERPASS.length); // a round that ran out the clock is not repeated
      forgetCandidates();
      const none = vi.fn().mockRejectedValue(new TypeError('Network request failed'));
      expect(((await fetchCandidates('hills', here, 'near', undefined, none, 0).catch((x: unknown) => x)) as PlacesUnavailable).why).toBe('offline');
      expect(none).toHaveBeenCalledTimes(OVERPASS.length);
    });
    it('does not take a server that gave up on the query (an empty list with an error remark) for an answer', async () => {
      const gaveUp = { ok: true, json: async () => ({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 21 seconds.' }) } as Response;
      const f = vi.fn().mockResolvedValueOnce(gaveUp).mockImplementationOnce(() => new Promise((r) => setTimeout(() => r(list), 5))).mockResolvedValueOnce(busy);
      expect((await fetchCandidates('hills', here, 'half', undefined, f, 0)).map((c) => c.name)).toEqual(['X']);
    });
    it('passes on the rider giving up', async () => {
      const ctl = new AbortController();
      const f = vi.fn().mockImplementation(async () => { ctl.abort(); throw Object.assign(new Error('aborted'), { name: 'AbortError' }); });
      await expect(fetchCandidates('hills', here, 'near', ctl.signal, f, 0)).rejects.toMatchObject({ name: 'AbortError' });
    });
    it('asks once for the same terrain around the same area, so Randomize costs nothing', async () => {
      const f = vi.fn().mockResolvedValue(ok([]));
      await fetchCandidates('lakes', here, 'half', undefined, f);
      await fetchCandidates('lakes', { lat: 12.99, lng: 77.61 }, 'half', undefined, f);
      expect(f).toHaveBeenCalledTimes(OVERPASS.length); // one round for the first ask, nothing for the second
    });

  });
});

describe('our place lists', () => {
  beforeEach(forgetCandidates);
  const INDEX = 'https://media.test/public/getlost/index.json';
  const json = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
  const karnataka = { id: 'karnataka', bbox: [74, 11.5, 78.6, 18.5], url: 'https://media.test/ka.json' };
  const tamilNadu = { id: 'tamil-nadu', bbox: [76.2, 8, 80.4, 13.6], url: 'https://media.test/tn.json' };
  const row = (id: string, km: number, terrain = 'hills') => [id, id, north(km).lat, north(km).lng, terrain];
  /** A host that serves the index and lists by URL; anything else (Overpass) has no signal. */
  const host = (files: Record<string, unknown>) => vi.fn(async (url: string) => {
    const v = files[url] as { ok?: boolean } | undefined;
    if (v) return typeof v.ok === 'boolean' ? v as Response : json(v); // a Response as given, else a JSON body
    throw new TypeError('Network request failed');
  });

  it('finds places from the list covering the rider with Overpass unreachable, the terrain only, within reach, once per place', async () => {
    const f = host({
      [INDEX]: { format: 1, regions: [karnataka, tamilNadu, { id: 'far', bbox: [90, 25, 95, 28], url: 'https://media.test/far.json' }] },
      [karnataka.url]: { format: 1, places: [row('node/1', 60), row('way/2', 70, 'lakes'), row('node/3', 400), ['broken']] },
      [tamilNadu.url]: { format: 1, places: [row('node/1', 60), row('node/4', 80)] },
    });
    const got = await fetchCandidates('hills', here, 'half', undefined, f, 0, INDEX);
    expect(got.map((c) => c.id).sort()).toEqual(['node/1', 'node/4']);
    expect(f.mock.calls.map(([u]) => u).sort()).toEqual([INDEX, karnataka.url, tamilNadu.url].sort()); // the far region is not fetched
    const r = await findLostPlace({ terrain: 'hills', reach: 'half', here }, { fetchCandidates: (t, h, re, s) => fetchCandidates(t, h, re, s, f, 0, INDEX), route: async (q) => dirs(q.stops[1]!, 90_000) });
    expect(r.ok).toBe(true);
  });
  it('reads the index and each list once a session', async () => {
    const f = host({ [INDEX]: { regions: [karnataka] }, [karnataka.url]: { places: [row('node/1', 60), row('way/2', 70, 'lakes')] } });
    await fetchCandidates('hills', here, 'half', undefined, f, 0, INDEX);
    await fetchCandidates('lakes', here, 'half', undefined, f, 0, INDEX);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('asks Overpass where no list covers the rider', async () => {
    const f = host({ [INDEX]: { regions: [{ ...karnataka, bbox: [90, 25, 95, 28] }] } });
    const e = await fetchCandidates('hills', here, 'near', undefined, f, 0, INDEX).catch((x: unknown) => x);
    expect((e as PlacesUnavailable).why).toBe('offline'); // Overpass's honest answer, not an empty list
    expect(f.mock.calls.filter(([u]) => OVERPASS.includes(u))).toHaveLength(OVERPASS.length);
  });
  it('asks Overpass when the list host fails, and does not keep the failure', async () => {
    const overpass = { ok: true, json: async () => ({ elements: [{ type: 'node', id: 9, lat: north(60).lat, lon: here.lng, tags: { name: 'Live' } }] }) } as Response;
    const f = host({ [INDEX]: { regions: [karnataka] }, [karnataka.url]: { ok: false, status: 503 } as Response, ...Object.fromEntries(OVERPASS.map((u) => [u, overpass])) });
    expect((await fetchCandidates('hills', here, 'half', undefined, f, 0, INDEX)).map((c) => c.name)).toEqual(['Live']);
  });
  it('passes on the rider giving up instead of falling back', async () => {
    const ctl = new AbortController();
    const f = vi.fn(async () => { ctl.abort(); throw Object.assign(new Error('aborted'), { name: 'AbortError' }); });
    await expect(fetchCandidates('hills', here, 'near', ctl.signal, f, 0, INDEX)).rejects.toMatchObject({ name: 'AbortError' });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('rejects a file that is not a list', () => {
    expect(() => parseList({})).toThrow();
    expect(parseList({ places: [['node/1', 'A', 1, 2, 'hills'], [1, 2]] })).toEqual([{ id: 'node/1', name: 'A', point: { lat: 1, lng: 2 }, terrain: 'hills' }]);
  });
});

describe('firstReachable', () => {
  it('skips a place with no road, and one whose road ends far from it (the lake with no way round)', async () => {
    const go = vi.fn()
      .mockRejectedValueOnce(new Error('routing 400'))
      .mockResolvedValueOnce(dirs(north(30), 70_000)) // ends 40 km short of a place 70 km away
      .mockResolvedValueOnce(dirs(north(90), 100_000));
    const got = await firstReachable([cand('a', 60), cand('b', 70), cand('c', 90, 'Nandi')], here, undefined, go);
    expect(got).toMatchObject({ id: 'c', name: 'Nandi' });
  });
  it('refuses a road that is a huge detour', async () => {
    const go = vi.fn().mockResolvedValue(dirs(north(60), 400_000));
    expect(await firstReachable([cand('a', 60)], here, undefined, go)).toBeUndefined();
  });
  it('sends the rider to the road, not the middle of the lake', async () => {
    const roadEnd = { lat: north(60).lat + 0.002, lng: here.lng };
    const got = await firstReachable([cand('a', 60)], here, undefined, vi.fn().mockResolvedValue(dirs(roadEnd, 65_000)));
    expect(got?.point).toEqual(roadEnd);
  });
  it('gives up after three tries', async () => {
    const go = vi.fn().mockRejectedValue(new Error('routing 400'));
    await firstReachable([cand('a', 60), cand('b', 61), cand('c', 62), cand('d', 63)], here, undefined, go);
    expect(go).toHaveBeenCalledTimes(3);
  });
  it('stops when the rider gives up', async () => {
    const abort = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    await expect(firstReachable([cand('a', 60)], here, undefined, vi.fn().mockRejectedValue(abort))).rejects.toThrow('Aborted');
  });
});

describe('findLostPlace', () => {
  const req = { terrain: 'hills' as const, reach: 'half' as const, here };
  it('finds a reachable place', async () => {
    const r = await findLostPlace(req, { fetchCandidates: async () => [cand('a', 60)], route: async () => dirs(north(60), 70_000) });
    expect(r).toMatchObject({ ok: true, place: { id: 'a' } });
  });
  it('says offline or busy when the place list cannot be fetched, and none when nothing is reachable', async () => {
    expect(await findLostPlace(req, { fetchCandidates: async () => { throw new PlacesUnavailable('offline'); } })).toEqual({ ok: false, why: 'offline' });
    expect(await findLostPlace(req, { fetchCandidates: async () => { throw new PlacesUnavailable('busy'); } })).toEqual({ ok: false, why: 'busy' });
    expect(await findLostPlace(req, { fetchCandidates: async () => [cand('a', 60)], route: async () => { throw new Error('routing 400'); } })).toEqual({ ok: false, why: 'none' });
    expect(await findLostPlace(req, { fetchCandidates: async () => [cand('far', 400)] })).toEqual({ ok: false, why: 'none' });
  });
  it('does not offer a place again once it has been seen', async () => {
    const r = await findLostPlace({ ...req, seen: ['a'] }, { fetchCandidates: async () => [cand('a', 60)], route: async () => dirs(north(60), 70_000) });
    expect(r).toEqual({ ok: false, why: 'none' });
  });
});
