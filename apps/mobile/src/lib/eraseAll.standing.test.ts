import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as string[], erase: async (): Promise<void> => {} }));
// Every store and helper eraseEverything touches is stubbed; only the order of the sign-out call matters here.
const state = () => new Proxy({}, { get: (_t, k) => (k === 'links' ? [] : k === 'checkin' ? undefined : () => undefined) });
const stub = () => ({ getState: state, setState: () => undefined });
for (const m of ['companion', 'crash', 'fixit', 'fuel', 'journal', 'legDirections', 'legacySharedLinks', 'legs', 'marks', 'seen', 'story', 'notifications', 'pillion', 'profile', 'region', 'rides', 'todos', 'trails', 'trips']) {
  vi.doMock(`@/store/${m}`, () => new Proxy({}, { get: () => stub(), has: () => true }));
}
vi.mock('@/features/home/quickPosition', () => ({ resetQuickPosition: vi.fn() }));
vi.mock('@/store/places', () => ({ usePlaces: { setState: () => undefined, getState: () => ({}) } }));
vi.mock('@/store/homeOffer', () => ({ useHomeOffer: { getState: () => ({ clear: () => undefined }) } }));
vi.mock('@/api/checkins', () => ({ arriveCheckin: vi.fn() }));
vi.mock('@/api/sharedRoutes', () => ({ deleteSharedRoute: vi.fn() }));
vi.mock('@/api/sync', () => ({ eraseCloudCopy: () => h.erase() }));
vi.mock('@/store/syncLocal', () => ({ useSyncLocal: { getState: () => ({ reset: () => {} }) } }));
vi.mock('@/store/syncKey', () => ({ forgetSync: async () => {} }));
vi.mock('@/lib/motionTraceFile', () => ({ traceDelete: vi.fn() }));
vi.mock('@/lib/backup/device', () => ({ eraseDocumentPhotos: vi.fn() }));
vi.mock('@/lib/legacyRoutes', () => ({ eraseLegacyRoutes: async () => [] }));
vi.mock('@/fixit/content', () => ({ useFixitCopy: { getState: () => ({ clear: vi.fn() }) } }));
vi.mock('@/fixit/artCache', () => ({ wipeArt: vi.fn(async () => undefined) }));
vi.mock('@/lib/signIn', () => ({ signOut: vi.fn(async () => { h.calls.push('signOut'); }) }));

describe('eraseEverything', () => {
  it('leaves the standing opt-out to signOut, which sends it before revoking the token', async () => {
    const { eraseEverything } = await import('./eraseAll');
    await eraseEverything('tok');
    expect(h.calls).toEqual(['signOut']);
  });

  // signOut revokes the token: sent first, it would leave the cloud delete refused.
  it('signs out only after the cloud copy is deleted', async () => {
    const { eraseEverything } = await import('./eraseAll');
    h.calls = [];
    h.erase = async () => { await new Promise((r) => setTimeout(r, 5)); h.calls.push('erased'); };
    expect(await eraseEverything('tok')).toBe(true);
    expect(h.calls).toEqual(['erased', 'signOut']);
  });

  it('says the cloud copy is still there when offline, and signs out all the same', async () => {
    const { eraseEverything } = await import('./eraseAll');
    h.calls = [];
    h.erase = async () => { throw new Error('offline'); };
    expect(await eraseEverything('tok')).toBe(false);
    expect(h.calls).toEqual(['signOut']);
  });

  it('does not wait for ever for a server that never answers', async () => {
    const { CLOUD_ERASE_WAIT_MS, eraseEverything } = await import('./eraseAll');
    vi.useFakeTimers();
    h.calls = [];
    h.erase = () => new Promise(() => {});
    const done = eraseEverything('tok');
    await vi.advanceTimersByTimeAsync(CLOUD_ERASE_WAIT_MS);
    expect(await done).toBe(false);
    expect(h.calls).toEqual(['signOut']);
    vi.useRealTimers();
  });
});
