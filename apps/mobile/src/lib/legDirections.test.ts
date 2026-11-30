import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Directions } from './turnByTurn';

const h = vi.hoisted(() => ({ fetch: vi.fn(), mem: new Map<string, string>() }));
vi.mock('./turnByTurn', () => ({ fetchDirections: h.fetch }));
vi.mock('@/store/persist', async () => {
  const { createJSONStorage } = await import('zustand/middleware');
  const s = createJSONStorage(() => ({ getItem: (k: string) => h.mem.get(k) ?? null, setItem: (k: string, v: string) => { h.mem.set(k, v); }, removeItem: (k: string) => { h.mem.delete(k); } }));
  return { storage: s, bigStorage: s };
});
vi.mock('@/store/routePrefs', () => ({ routePrefs: () => undefined }));

import { useLegDirections, MAX_LEGS } from '@/store/legDirections';
import { cacheDay, cacheLeg, fallbackFor, legKey, legsOf } from './legDirections';

const M = 1 / 111_320;
const at = (m: number) => ({ lat: 13 + m * M, lng: 77.6 });
const road = (from: number, to: number): Directions => ({ line: [at(from), at(to)], steps: [], totalM: Math.abs(to - from), etaMin: 1 });
const s = (id: string, m: number | null, via?: boolean) => ({ id, name: id, ...(m === null ? {} : { point: at(m) }), ...(via ? { via } : {}) });

beforeEach(() => {
  h.fetch.mockReset();
  h.fetch.mockImplementation(async (from: { lat: number }, to: { lat: number }) => ({ line: [from, to], steps: [], totalM: 1, etaMin: 1 }));
  useLegDirections.getState().wipe();
});

describe('legsOf', () => {
  it('pairs each destination with the one before, through the pass-through places between', () => {
    expect(legsOf([s('a', 0), s('v', 1000, true), s('typed', null), s('b', 2000), s('c', 3000)])).toEqual([
      { from: at(0), via: [at(1000)], to: at(2000) }, { from: at(2000), via: [], to: at(3000) },
    ]);
  });
  it('follows pass-through places after the last destination one at a time', () => {
    expect(legsOf([s('a', 0), s('v', 1000, true), s('w', 2000, true)])).toEqual([{ from: at(0), via: [], to: at(1000) }, { from: at(1000), via: [], to: at(2000) }]);
  });
  it('is keyed by where the places are, not by their ids', () => {
    expect(legKey(at(0), [], at(1000))).toBe(legKey({ ...at(0) }, [], at(1000.2)));
    expect(legKey(at(0), [at(500)], at(1000))).not.toBe(legKey(at(0), [], at(1000)));
  });
});

describe('cacheDay', () => {
  it('fetches each leg once, through its pass-through places, and survives a failure', async () => {
    h.fetch.mockRejectedValueOnce(new Error('offline'));
    const stops = [s('a', 0), s('v', 1000, true), s('b', 2000), s('c', 3000)];
    await cacheDay(stops);
    expect(useLegDirections.getState().legs).toHaveLength(1);
    await cacheDay(stops);
    await cacheDay(stops);
    expect(h.fetch).toHaveBeenCalledTimes(3);
    expect(h.fetch.mock.calls[0]![2]).toMatchObject({ via: [at(1000)] });
  });
  it('keeps only the newest roads', async () => {
    await cacheDay(Array.from({ length: MAX_LEGS + 5 }, (_, i) => s(`${i}`, i * 1000)));
    expect(useLegDirections.getState().legs).toHaveLength(MAX_LEGS);
  });
});

describe('cacheLeg and fallbackFor', () => {
  it('keeps the road from where the rider is, unless a kept road to the place already passes there', async () => {
    await cacheLeg(at(0), [], { point: at(2000) });
    await cacheLeg(at(100), [], { point: at(2000) });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    await cacheLeg({ lat: at(0).lat, lng: 77.7 }, [], { point: at(2000) });
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });
  it('gives a kept road ending within 150 m of the place, the one nearest the rider, as a copy', () => {
    const near = road(1000, 5000), far = road(-9000, 5100);
    useLegDirections.getState().add('far', far);
    useLegDirections.getState().add('near', near);
    const got = fallbackFor(at(5050), at(1200));
    expect(got).toEqual(near);
    expect(got).not.toBe(near);
    expect(fallbackFor(at(5400), at(1200))).toBeUndefined();
  });
});
