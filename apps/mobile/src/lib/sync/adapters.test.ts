import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ mem: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => m.mem.get(k) ?? null,
  setItem: async (k: string, v: string) => { m.mem.set(k, v); },
  removeItem: async (k: string) => { m.mem.delete(k); },
} }));
vi.mock('@/store/rides', () => ({ useRides: {} }));

const trail = { kind: 'trail', slug: 'nandi', name: 'Nandi Hills', status: 'good', statusLabel: 'Open' };
const data = (name: string) => ({ name, rideIds: [], createdAt: 1, days: [{ id: 'd1', route: trail }, { id: 'd2', route: { kind: 'mine', id: 'r9', name: 'Theirs' } }] });

describe('a trip arriving from a phone on an older app', () => {
  it.each(['put', 'applyMany'] as const)('is stored in the new shape through %s, keeping a route only the other phone has', async (how) => {
    const { tripsAdapter } = await import('./adapters');
    const { useTrips } = await import('@/store/trips');
    useTrips.setState({ trips: [{ id: 'known', name: 'k', rideIds: [], createdAt: 1 }] });
    for (const id of ['known', 'new']) {
      if (how === 'put') tripsAdapter.put(id, data(id), 1);
      else tripsAdapter.applyMany!([{ type: 'put', id, data: data(id), updatedAt: 1 }]);
    }
    for (const id of ['known', 'new']) {
      const days = tripsAdapter.get(id)!.data.days as { route?: unknown; stops?: { line?: unknown }[] }[];
      expect(days[0]!.route).toBeUndefined();
      expect(days[0]!.stops![0]!.line).toMatchObject({ kind: 'trail', slug: 'nandi' });
      expect(days[1]!.route).toMatchObject({ id: 'r9' });
    }
  });
});
