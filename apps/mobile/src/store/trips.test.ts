import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ mem: new Map<string, string>(), unreadable: new Set<string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => { if (m.unreadable.has(k)) throw new Error('Row too big to fit into CursorWindow'); return m.mem.get(k) ?? null; },
  setItem: async (k: string, v: string) => { m.mem.set(k, v); },
  removeItem: async (k: string) => { m.mem.delete(k); },
} }));

const trail = { kind: 'trail', slug: 'nandi', name: 'Nandi Hills', status: 'good', statusLabel: 'Open' };
const trips = [
  { id: 't1', name: 'Coorg', rideIds: ['a'], createdAt: 1, startDate: '2026-12-01', days: [{ id: 'd1', route: { kind: 'mine', id: 'r1', name: 'Bengaluru to Madikeri' } }, { id: 'd2', route: trail }] },
  { id: 't2', name: 'Old', rideIds: ['b'], createdAt: 2 },
];
const routes = [{ id: 'r1', name: 'Bengaluru to Madikeri', points: [{ lat: 12.97, lng: 77.59 }, { lat: 12.42, lng: 75.73 }], distanceKm: 260, createdAt: 1 }];
const save = (key: string, state: unknown, version = 0) => m.mem.set(key, JSON.stringify({ state, version }));
const stored = () => JSON.parse(m.mem.get('myto-trips')!) as { version: number; state: { trips: any[] } };

async function load() {
  vi.resetModules();
  const { useTrips } = await import('./trips');
  await vi.waitFor(() => expect(useTrips.persist.hasHydrated()).toBe(true));
  return useTrips;
}

describe('loading trips saved before days held places', () => {
  beforeEach(() => { m.mem.clear(); m.unreadable.clear(); });

  it('converts them, saves them as version 1 and keeps the saved routes on the phone', async () => {
    save('myto-trips', { trips }); save('myto-routes', { routes });
    const s = await load();
    const got = s.getState().trips;
    expect(got.map((t) => [t.id, t.rideIds])).toEqual([['t1', ['a']], ['t2', ['b']]]);
    expect(got[0]!.days![0]!.stops!.map((x) => x.name)).toEqual(['Bengaluru', 'Madikeri']);
    expect(got[0]!.days![1]!.stops![0]!.line).toMatchObject({ kind: 'trail', slug: 'nandi' });
    expect(stored().version).toBe(1);
    expect(stored().state.trips).toEqual(got);
    expect(m.mem.has('myto-routes')).toBe(true);
  });

  it('reads the same again on the next start', async () => {
    save('myto-trips', { trips }); save('myto-routes', { routes });
    const first = (await load()).getState().trips;
    expect((await load()).getState().trips).toEqual(first);
  });

  it('keeps every trip, and the old route on its day, when the saved routes cannot be read', async () => {
    save('myto-trips', { trips }); save('myto-routes', { routes });
    m.unreadable.add('myto-routes');
    const got = (await load()).getState().trips;
    expect(got).toHaveLength(2);
    expect((got[0]!.days![0] as { route?: unknown }).route).toEqual(trips[0]!.days![0]!.route);
    expect((stored().state.trips[0].days[0] as { route?: unknown }).route).toBeDefined();
  });

  it('keeps every trip when the saved routes are damaged or were never saved', async () => {
    for (const raw of ['{not json', '{"state":{"routes":"x"}}', undefined]) {
      m.mem.clear(); save('myto-trips', { trips }); if (raw) m.mem.set('myto-routes', raw);
      const got = (await load()).getState().trips;
      expect(got).toHaveLength(2);
      expect((got[0]!.days![0] as { route?: unknown }).route).toBeDefined();
    }
  });

  it('runs again from the untouched old data if the app stopped before the result was saved', async () => {
    save('myto-trips', { trips }); save('myto-routes', { routes });
    const before = m.mem.get('myto-trips')!;
    await load();
    m.mem.set('myto-trips', before);
    expect((await load()).getState().trips[0]!.days![0]!.stops).toHaveLength(2);
  });

  it('starts a new trip with a place on its first day', async () => {
    const s = await load();
    const stop = { id: 'x', name: 'Nandi Hills', kind: 'other' as const, line: { kind: 'trail' as const, slug: 'nandi', status: 'good' as const, statusLabel: 'Open' } };
    const id = s.getState().create({ name: 'N', startDate: '2026-12-01', dayCount: 2, stop });
    const t = s.getState().trips.find((x) => x.id === id)!;
    expect(t.days![0]!.stops).toEqual([stop]);
    expect(t.days![1]!.stops).toBeUndefined();
  });
});
