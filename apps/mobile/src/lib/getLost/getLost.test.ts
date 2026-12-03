import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LatLng } from '../geo';
import type { Directions } from '../routing';
import { coarse, fetchCandidates, forgetCandidates, overpassQuery, parseCandidates } from './candidates';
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
    it('tries the second server when the first fails', async () => {
      const f = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(ok([{ type: 'node', id: 1, lat: 1, lon: 1, tags: { name: 'X' } }]));
      expect((await fetchCandidates('hills', here, 'half', undefined, f)).map((c) => c.name)).toEqual(['X']);
      expect(f).toHaveBeenCalledTimes(2);
    });
    it('asks once for the same terrain around the same area, so Randomize costs nothing', async () => {
      const f = vi.fn().mockResolvedValue(ok([]));
      await fetchCandidates('lakes', here, 'half', undefined, f);
      await fetchCandidates('lakes', { lat: 12.99, lng: 77.61 }, 'half', undefined, f);
      expect(f).toHaveBeenCalledTimes(1);
    });
    it('throws when no server answers', async () => {
      await expect(fetchCandidates('hills', here, 'near', undefined, vi.fn().mockResolvedValue({ ok: false, status: 429 } as Response))).rejects.toThrow('overpass 429');
    });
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
  it('says offline when the place list cannot be fetched, and none when nothing is reachable', async () => {
    expect(await findLostPlace(req, { fetchCandidates: async () => { throw new Error('overpass 429'); } })).toEqual({ ok: false, why: 'offline' });
    expect(await findLostPlace(req, { fetchCandidates: async () => [cand('a', 60)], route: async () => { throw new Error('routing 400'); } })).toEqual({ ok: false, why: 'none' });
    expect(await findLostPlace(req, { fetchCandidates: async () => [cand('far', 400)] })).toEqual({ ok: false, why: 'none' });
  });
  it('does not offer a place again once it has been seen', async () => {
    const r = await findLostPlace({ ...req, seen: ['a'] }, { fetchCandidates: async () => [cand('a', 60)], route: async () => dirs(north(60), 70_000) });
    expect(r).toEqual({ ok: false, why: 'none' });
  });
});
