import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useOsm } from '@/store/osm';
import { shareQueued } from './osmShare';

const kc = vi.hoisted(() => { process.env.EXPO_PUBLIC_OSM_CLIENT_ID = 'test'; return { read: vi.fn<() => Promise<string | null>>(), write: vi.fn(async () => {}) }; });
const mk = vi.hoisted(() => async <T extends object>(init: (set: (p: Partial<T>) => void) => T) => (await import('zustand')).create<T>((set) => init(set)));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK: 1, getItemAsync: kc.read, setItemAsync: kc.write, deleteItemAsync: vi.fn() }));
vi.mock('expo-crypto', () => ({ getRandomValues: (out: Uint8Array) => out }));
vi.mock('expo-web-browser', () => ({}));
vi.mock('./savedPlaces', () => ({ savedPlaces: () => [] }));
vi.mock('@/store/osm', async () => ({
  sharingOn: () => true,
  useOsm: await mk<{ connected: boolean; pending: string[]; setConnected: (c: boolean) => void; settle: () => void }>((set) => ({ connected: true, pending: ['r'], setConnected: (connected) => set({ connected }), settle: () => set({ pending: [] }) })),
}));
vi.mock('@/store/rides', async () => ({ useRides: await mk(() => ({ rides: [{ id: 'r', distanceKm: 11, points: Array.from({ length: 1000 }, (_, i) => ({ lat: 12 + i * 0.0001, lng: 77 })) }] })) }));

const locked = () => Promise.reject(new Error('User interaction is not allowed.'));
const upload = vi.fn(async () => ({ ok: true, status: 200 }));

describe('sharing with OpenStreetMap while the phone is locked', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('fetch', upload); useOsm.setState({ connected: true, pending: ['r'] }); });

  // Sentry MYTO-MOBILE-4: the 30 s retry runs in the background, and the token read rejected there with nothing to catch it.
  it('resolves, stays connected and keeps the queue', async () => {
    kc.read.mockImplementation(locked);
    await expect(shareQueued()).resolves.toBeUndefined();
    expect(useOsm.getState()).toMatchObject({ connected: true, pending: ['r'] });
    expect(upload).not.toHaveBeenCalled();
  });
  it('does the same when the phone locks between the check and the upload', async () => {
    kc.read.mockResolvedValueOnce('token').mockImplementation(locked);
    await shareQueued();
    expect(useOsm.getState()).toMatchObject({ connected: true, pending: ['r'] });
    expect(upload).not.toHaveBeenCalled();
  });
  it('a token that is really gone still shows as not connected', async () => {
    kc.read.mockResolvedValue(null);
    await shareQueued();
    expect(useOsm.getState()).toMatchObject({ connected: false, pending: ['r'] });
  });
  it('sends once the token can be read, and keeps it readable after the first unlock', async () => {
    kc.read.mockResolvedValue('token');
    await shareQueued();
    expect(useOsm.getState().pending).toEqual([]);
    expect(kc.write).toHaveBeenCalledWith('myto-osm-token', 'token', { keychainAccessible: 1 });
  });
});

describe('the Keychain is read in one place', () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : files(p)) : /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
  it('nothing but store/authStorage.ts calls getItemAsync, so a locked phone cannot reject unhandled', () => {
    const bad = ['app', 'src', 'modules'].flatMap((d) => files(join(__dirname, '..', '..', d)))
      .filter((f) => !f.endsWith(['store', 'authStorage.ts'].join(sep)) && /getItemAsync/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
