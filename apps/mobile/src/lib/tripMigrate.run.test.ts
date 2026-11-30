import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ mem: new Map<string, string>(), unreadable: new Set<string>(), unwritable: new Set<string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => { if (m.unreadable.has(k)) throw new Error('unreadable'); return m.mem.get(k) ?? null; },
  setItem: async (k: string, v: string) => { if (m.unwritable.has(k)) throw new Error('disk full'); m.mem.set(k, v); },
  removeItem: async (k: string) => { m.mem.delete(k); },
} }));
vi.mock('@/store/trails', async () => {
  const { create } = await import('zustand');
  const { persist, createJSONStorage } = await import('zustand/middleware');
  const storage = (await import('@react-native-async-storage/async-storage')).default;
  return { useTrailStore: create(persist(() => ({ offline: { nandi: { detail: { location: { lat: 13.37, lon: 77.68 } } } } }), { name: 'myto-trails', storage: createJSONStorage(() => storage) })) };
});

const save = (key: string, state: unknown, version: number) => m.mem.set(key, JSON.stringify({ state, version }));
const trips = [{ id: 't1', name: 'Coorg', rideIds: [], createdAt: 1, startDate: '2026-12-01', days: [
  { id: 'd1', route: { kind: 'mine', id: 'r1', name: 'A to B' } },
  { id: 'd2', stops: [{ id: 'd2:trail:nandi', name: 'Nandi', kind: 'other', line: { kind: 'trail', slug: 'nandi', status: 'good', statusLabel: 'Open' } }] },
] }];
const routes = [{ id: 'r1', name: 'A to B', points: [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }], distanceKm: 1, createdAt: 1, sharedUrl: 'https://x.test/route/abc' }];

async function start() {
  vi.resetModules();
  const run = await import('./tripMigrate.run');
  const { useTrips } = await import('@/store/trips');
  const { useLegacyLinks } = await import('@/store/legacySharedLinks');
  return { run, useTrips, useLegacyLinks };
}

describe('finishing the move from saved routes at app start', () => {
  beforeEach(() => { m.mem.clear(); m.unreadable.clear(); m.unwritable.clear(); });

  it('converts days left over from a start that could not read the routes, and fills trail points', async () => {
    save('myto-trips', { trips }, 1); save('myto-routes', { routes }, 0);
    const a = await start();
    await expect(a.run.runTripMigration()).resolves.toBe(true);
    const days = a.useTrips.getState().trips[0]!.days!;
    expect(days[0]!.stops!.map((s) => s.name)).toEqual(['A', 'B']);
    expect(days[1]!.stops![0]!.point).toEqual({ lat: 13.37, lng: 77.68 });
    expect(JSON.parse(m.mem.get('myto-trips')!).state.trips[0].days[0].stops).toHaveLength(2);
    expect(JSON.parse(m.mem.get('myto-shared-links')!).state.links).toEqual([{ id: 'abc', url: 'https://x.test/route/abc', name: 'A to B' }]);
  });

  it('can run twice without doubling anything', async () => {
    save('myto-trips', { trips }, 0); save('myto-routes', { routes }, 0);
    const a = await start(); await a.run.runTripMigration();
    const first = m.mem.get('myto-trips');
    const b = await start(); await b.run.runTripMigration();
    expect(m.mem.get('myto-trips')).toBe(first);
    expect(b.useLegacyLinks.getState().links).toHaveLength(1);
  });

  it('says the routes are still needed when they cannot be read, and changes no route day', async () => {
    save('myto-trips', { trips }, 0); save('myto-routes', { routes }, 0);
    m.unreadable.add('myto-routes');
    const a = await start();
    await expect(a.run.runTripMigration()).resolves.toBe(false);
    expect((a.useTrips.getState().trips[0]!.days![0] as { route?: unknown }).route).toBeDefined();
  });

  it('deletes the old routes row once the days and links are saved', async () => {
    save('myto-trips', { trips }, 0); save('myto-routes', { routes }, 0);
    const a = await start(); await a.run.finishTripMigration();
    expect(m.mem.has('myto-routes')).toBe(false);
    expect(a.useLegacyLinks.getState().links).toHaveLength(1);
  });

  it('keeps the old routes row when they cannot be read, or a save fails', async () => {
    save('myto-trips', { trips }, 0); save('myto-routes', { routes }, 0);
    m.unreadable.add('myto-routes');
    await (await start()).run.finishTripMigration();
    expect(m.mem.has('myto-routes')).toBe(true);
    m.unreadable.clear(); m.unwritable.add('myto-shared-links');
    await expect((await start()).run.finishTripMigration()).rejects.toThrow('disk full');
    expect(m.mem.has('myto-routes')).toBe(true);
  });

  it('fails, so the routes are kept, when the shared links cannot be saved', async () => {
    save('myto-trips', { trips }, 1); save('myto-routes', { routes }, 0);
    m.unwritable.add('myto-shared-links');
    const a = await start();
    await expect(a.run.runTripMigration()).rejects.toThrow('disk full');
  });
});
