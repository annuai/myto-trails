import { describe, expect, it, vi } from 'vitest';
import { writeBackup } from './export';
import { applyBackup, openBackupFile } from './import';
import type { Snapshot } from './format';

const m = vi.hoisted(() => ({ mem: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => m.mem.get(k) ?? null,
  setItem: async (k: string, v: string) => { m.mem.set(k, v); },
  removeItem: async (k: string) => { m.mem.delete(k); },
} }));
vi.mock('expo-sharing', () => ({}));
vi.mock('expo-document-picker', () => ({}));
vi.mock('expo-file-system', () => ({}));
const swap = () => ({ finalize: () => undefined, rollback: () => undefined });
vi.mock('../localMedia', () => ({ commitStaged: swap, discardStaged: () => undefined, stagePhoto: async () => undefined, deleteAllPhotos: () => undefined, hasPhoto: () => false, readPhotoBase64: async () => '' }));
vi.mock('../journalMedia', () => ({ commitStaged: swap, discardStaged: () => undefined, stageMedia: async () => undefined, hasMedia: () => false, readBase64: async () => '' }));
vi.mock('../fixTopSpeeds', () => ({ withCorrectTopSpeeds: (r: unknown) => r }));
vi.mock('@/store/trails', () => ({ useTrailStore: { getState: () => ({ offline: {} }) } }));
const store = (state: Record<string, unknown>) => ({ getState: () => state, setState: () => undefined });
vi.mock('@/store/journal', () => ({ useJournal: store({ entries: [], restore: () => undefined }) }));
vi.mock('@/store/profile', () => ({ useProfile: store({ contacts: [], medical: {}, photos: [], restore: () => undefined }) }));
vi.mock('@/store/fuel', () => ({ useFuel: store({ history: [], restore: () => undefined }) }));
vi.mock('@/store/rides', () => ({ useRides: store({ rides: [] }) }));
vi.mock('@/store/places', () => ({ usePlaces: store({ endStrikes: { home: 0, work: 0 } }) }));
vi.mock('@/store/companion', () => ({ useCompanion: store({ autoEnd: true, batterySaver: false }) }));

const PASS = 'correct horse battery';
/** A backup as the app wrote it before days held places: saved routes beside trips that point at them. */
const oldFile = {
  contacts: [], medical: {}, photos: [], todos: [], rides: [], journal: [],
  routes: [{ id: 'r1', name: 'A to B', points: [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }], distanceKm: 1, createdAt: 1, sharedUrl: 'https://x.test/route/abc' }],
  trips: [{ id: 't1', name: 'Coorg', rideIds: [], createdAt: 1, days: [{ id: 'd1', route: { kind: 'mine', id: 'r1', name: 'A to B' } }] }],
} as unknown as Snapshot;

async function bytes(s: Snapshot) {
  const out: number[] = [];
  await writeBackup(s, { has: () => false, read: async () => '' }, { has: () => false, read: async () => '' }, PASS, { write: async (b) => { for (const x of b) out.push(x); } });
  let at = 0; const all = new Uint8Array(out);
  return { read: async (n: number) => { const p = all.slice(at, at + n); at += p.length; return p; } };
}

describe('restoring a backup made with saved routes', () => {
  it.each(['replace', 'merge'] as const)('turns the route days into places and keeps the shared link (%s)', async (mode) => {
    const { phoneTarget } = await import('./device');
    const { useTrips } = await import('@/store/trips');
    const { useLegacyLinks } = await import('@/store/legacySharedLinks');
    useTrips.setState({ trips: [] }); useLegacyLinks.setState({ links: [] });
    await applyBackup(await openBackupFile(await bytes(oldFile), PASS), mode, phoneTarget);
    expect(useTrips.getState().trips[0]!.days![0]!.stops!.map((x) => x.name)).toEqual(['A', 'B']);
    expect(useLegacyLinks.getState().links.map((l) => l.id)).toEqual(['abc']);
  });
  it('no longer writes saved routes into a new backup', async () => {
    const { currentSnapshot } = await import('./device');
    expect(currentSnapshot()).not.toHaveProperty('routes');
  });
});
