// Where encrypted sync's key lives: only readable by the sign-in that saved it, and an unreadable Keychain is "locked", never signed out.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ kc: new Map<string, string>(), options: new Map<string, unknown>(), locked: false, token: 'tok-a' as string | null, cleared: 0, resets: 0, local: [] as object[], media: 0 }));
vi.mock('@/store/mediaQueue', () => ({ useMediaQueue: { getState: () => ({ reset: () => { h.media += 1; } }) } }));
vi.mock('@/store/syncLocal', () => ({ useSyncLocal: { setState: (x: object) => { h.local.push(x); } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 3,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 4,
  getItemAsync: async (k: string) => { if (h.locked) throw new Error('User interaction is not allowed'); return h.kc.get(k) ?? null; },
  setItemAsync: async (k: string, v: string, o?: unknown) => { h.kc.set(k, v); h.options.set(k, o); },
  deleteItemAsync: async (k: string) => { h.kc.delete(k); },
}));
vi.mock('@/store/auth', () => ({ useAuth: { getState: () => ({ token: h.token, clear: () => { h.cleared += 1; } }) } }));
vi.mock('@/store/sync', () => ({ resetSync: () => { h.resets += 1; } }));

import { forgetSync, readKey, readPending, saveKey, savePending, type PendingSetup } from './syncKey';

const key = { userId: 'user-1', keyId: 'ab'.repeat(16), key: new Uint8Array(32).fill(9) };
const pending: PendingSetup = { kind: 'new', userId: key.userId, keyId: key.keyId, key: 'a2V5', keyring: { v: 1 }, recoveryCode: 'MYTO-AAAA', confirmed: false };

beforeEach(() => { h.kc.clear(); h.options.clear(); h.locked = false; h.token = 'tok-a'; h.cleared = 0; h.resets = 0; h.local = []; h.media = 0; });

describe('the sync key', () => {
  it('comes back for the sign-in that saved it, kept readable after the first unlock and out of backups', async () => {
    await saveKey(key, 'tok-a');
    expect(await readKey()).toEqual(key);
    expect([...h.options.values()]).toEqual([{ keychainAccessible: 4 }]);
    expect([...h.kc.values()].join()).not.toContain('tok-a');
  });
  // Saved by an earlier build as AFTER_FIRST_UNLOCK, which a phone backup carries to whoever restores it.
  it('moves a key and an unfinished setup saved the old way out of backups when read', async () => {
    await saveKey(key, 'tok-a');
    await savePending(pending, 'tok-a');
    for (const k of h.kc.keys()) h.options.set(k, { keychainAccessible: 3 });
    expect(await readKey()).toEqual(key);
    await new Promise((r) => setTimeout(r, 0));
    expect([...h.options.values()]).toEqual([{ keychainAccessible: 4 }, { keychainAccessible: 4 }]);
    expect(await readPending()).toEqual(pending);
  });
  it('is not given to another sign-in, or to nobody', async () => {
    await saveKey(key, 'tok-a');
    h.token = 'tok-b';
    expect(await readKey()).toBeNull();
    h.token = null;
    expect(await readKey()).toBeNull();
  });
  it('reads as locked when the Keychain cannot be read, and signs nobody out', async () => {
    await saveKey(key, 'tok-a');
    h.locked = true;
    expect(await readKey()).toBeNull();
    expect(h.cleared).toBe(0);
    h.locked = false;
    expect(await readKey()).toEqual(key);
  });
  it('treats a damaged value as locked', async () => {
    await saveKey(key, 'tok-a');
    for (const k of h.kc.keys()) h.kc.set(k, '{"v":1');
    expect(await readKey()).toBeNull();
  });
  it('is not saved for a sign-in that has ended', async () => {
    h.token = null;
    await expect(saveKey(key, 'tok-a')).rejects.toThrow();
    expect(h.kc.size).toBe(0);
  });
  it('keeps an unfinished setup for the same sign-in only', async () => {
    await savePending(pending, 'tok-a');
    expect(await readPending()).toEqual(pending);
    h.token = 'tok-b';
    expect(await readPending()).toBeNull();
  });
  it('forgetSync resets sync and deletes the key and any unfinished setup', async () => {
    await saveKey(key, 'tok-a');
    await savePending(pending, 'tok-a');
    await forgetSync();
    expect(h.resets).toBe(1);
    // Photo sync goes back to off: the next account did not ask for it.
    expect(h.media).toBe(1);
    expect(h.kc.size).toBe(0);
    // What the old account's cloud copy sent that this version cannot hold must not be sent up under the next one.
    expect(h.local).toEqual([{ unknownSettings: {}, carry: {}, removed: {} }]);
  });
});
