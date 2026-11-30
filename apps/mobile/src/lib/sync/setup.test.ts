// Setting encrypted sync up: nothing is uploaded before the recovery code is confirmed, and an interruption never loses it.

import { beforeEach, describe, expect, it, vi } from 'vitest';

type Ring = { keyId: string; version: number; keyring: Record<string, unknown> };
const h = vi.hoisted(() => ({
  kc: new Map<string, string>(), token: 'tok-a' as string | null,
  server: null as null | { keyId: string; version: number; keyring: Record<string, unknown> }, offline: false, me: { id: 'user-1' } as { id?: string },
  media: 0, started: [] as { keyring?: unknown }[], puts: [] as unknown[], disabled: [] as boolean[],
  sync: { enabled: false, v2: null as null | { keyId: string }, migration: null as null | { keyId: string; step: string } },
}));
vi.mock('@/store/mediaQueue', () => ({ useMediaQueue: { getState: () => ({ reset: () => { h.media += 1; } }) } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 3,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 4,
  getItemAsync: async (k: string) => h.kc.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { h.kc.set(k, v); },
  deleteItemAsync: async (k: string) => { h.kc.delete(k); },
}));
vi.mock('@/store/auth', () => ({ useAuth: { getState: () => ({ token: h.token }) } }));
vi.mock('@/store/sync', () => ({ resetSync: () => {}, useSync: { getState: () => h.sync } }));
vi.mock('@/store/syncLocal', () => ({ useSyncLocal: { setState: () => {} } }));
vi.mock('@/api/client', () => {
  class ApiFailure extends Error { constructor(readonly status: number, readonly code: string, m: string) { super(m); } }
  return { ApiFailure, api: async () => h.me };
});
vi.mock('@/api/syncV2', async () => {
  const { ApiFailure } = await import('@/api/client');
  const online = () => { if (h.offline) throw new ApiFailure(0, 'network', 'offline'); };
  return {
    getSyncKeyring: async () => { online(); return h.server; },
    syncV2Api: () => ({
      async putKeyring(b: { keyring: Record<string, unknown>; keyId: string; ifVersion: number }) {
        online(); h.puts.push(b);
        if (h.server && h.server.version !== b.ifVersion) return 'version_conflict';
        h.server = { keyId: b.keyId, version: b.ifVersion + 1, keyring: b.keyring };
        return 'ok';
      },
    }),
  };
});
vi.mock('@/lib/sync/syncNow', () => ({
  startSyncV2: async (a: { keyring?: unknown }) => { h.started.push(a); },
  disableSync: async (o: { eraseCloud: boolean }) => { if (o.eraseCloud && h.offline) throw new Error('offline'); h.disabled.push(o.eraseCloud); },
}));

import { unlockWithPassphrase, unlockWithRecoveryCode } from '@/lib/syncCrypto';
import { readKey, readPending } from '@/store/syncKey';
import {
  changeSyncPassphrase, confirmRecoveryCode, deleteCloudCopy, discardPending, finishPending, prepareNewCopy, prepareNewCode, turnOffSync, turnOnSync, unlockSync,
} from './setup';

const PASS = 'correct horse battery';
const lastGroup = async () => (await readPending())!.recoveryCode.slice(-4);

beforeEach(() => {
  h.kc.clear(); h.token = 'tok-a'; h.server = null; h.offline = false; h.me = { id: 'user-1' };
  h.media = 0; h.started = []; h.puts = []; h.disabled = []; h.sync = { enabled: false, v2: null, migration: null };
});

describe('a new cloud copy', () => {
  it('uploads and starts nothing until the code is confirmed, and shows the same code after an interruption', async () => {
    const seen: number[] = [];
    await prepareNewCopy('tok-a', PASS, (p) => seen.push(p));
    const code = (await readPending())!.recoveryCode;
    expect(h.started).toEqual([]);
    expect(h.puts).toEqual([]);
    expect(await readKey()).toBeNull();
    expect(await finishPending('tok-a')).toBe('none');
    expect((await readPending())!.recoveryCode).toBe(code);
    expect(seen.at(-1)).toBe(1);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });
  it('refuses a wrong last group and starts nothing', async () => {
    await prepareNewCopy('tok-a', PASS);
    await expect(confirmRecoveryCode('tok-a', 'ZZZZ')).rejects.toThrow('last 4');
    expect(h.started).toEqual([]);
    expect((await readPending())!.confirmed).toBe(false);
  });
  it('saves the key and starts sync with the keyring once confirmed, typed in any case', async () => {
    await prepareNewCopy('tok-a', PASS);
    const { keyring, keyId } = (await readPending()) as { keyring: unknown; keyId: string };
    await confirmRecoveryCode('tok-a', ` ${(await lastGroup()).toLowerCase()} `);
    expect(h.started).toHaveLength(1);
    expect(h.started[0]!.keyring).toEqual(keyring);
    expect((await readKey())!.keyId).toBe(keyId);
  });
  it('keeps the keyring until sync reports it uploaded, and starts again if that state was lost', async () => {
    await prepareNewCopy('tok-a', PASS);
    h.offline = true;
    await confirmRecoveryCode('tok-a', await lastGroup());
    expect((await readPending())!.confirmed).toBe(true);
    await finishPending('tok-a');
    expect(h.started).toHaveLength(2);
    const { keyId } = (await readPending())!;
    h.sync = { enabled: true, v2: { keyId }, migration: { keyId, step: 'push' } };
    expect(await finishPending('tok-a')).toBe('done');
    expect(await readPending()).toBeNull();
  });
  it('drops the unfinished copy when another phone set sync up first, and says the code is no good', async () => {
    await prepareNewCopy('tok-a', PASS);
    h.server = { keyId: 'cd'.repeat(16), version: 1, keyring: {} };
    await expect(confirmRecoveryCode('tok-a', await lastGroup())).rejects.toThrow('another phone');
    expect(h.started).toEqual([]);
    expect(await readPending()).toBeNull();
    expect(await readKey()).toBeNull();
  });
  it('is refused when a cloud copy already exists, or the server cannot say who the rider is', async () => {
    h.server = { keyId: 'cd'.repeat(16), version: 1, keyring: {} };
    await expect(prepareNewCopy('tok-a', PASS)).rejects.toThrow('already');
    h.server = null; h.me = {};
    await expect(prepareNewCopy('tok-a', PASS)).rejects.toThrow('not ready');
    expect(await readPending()).toBeNull();
  });
  it('can be given up before it is confirmed', async () => {
    await prepareNewCopy('tok-a', PASS);
    await discardPending();
    expect(await readPending()).toBeNull();
  });
});

/** A cloud copy made the real way, as another phone would leave it. */
async function otherPhoneSetUp(): Promise<{ code: string; ring: Ring }> {
  await prepareNewCopy('tok-a', PASS);
  const p = (await readPending())!;
  h.server = { keyId: p.keyId, version: 1, keyring: p.keyring };
  h.kc.clear();
  return { code: p.recoveryCode, ring: h.server };
}

describe('joining and changing', () => {
  it('unlocks with the passphrase or the recovery code and starts sync without a keyring', async () => {
    const { code } = await otherPhoneSetUp();
    await expect(unlockSync('tok-a', { passphrase: 'wrong passphrase' })).rejects.toThrow('Wrong');
    expect(h.started).toEqual([]);
    await unlockSync('tok-a', { passphrase: PASS });
    await unlockSync('tok-a', { recoveryCode: code });
    expect(h.started).toHaveLength(2);
    expect(h.started.every((s) => s.keyring === undefined)).toBe(true);
    expect(await readKey()).not.toBeNull();
  });
  it('changes the passphrase without touching the recovery code', async () => {
    const { code } = await otherPhoneSetUp();
    await unlockSync('tok-a', { passphrase: PASS });
    await changeSyncPassphrase('tok-a', 'a much newer passphrase');
    await expect(unlockWithPassphrase(h.server!.keyring, 'user-1', 'a much newer passphrase')).resolves.toBeTruthy();
    await expect(unlockWithRecoveryCode(h.server!.keyring, 'user-1', code)).resolves.toBeTruthy();
  });
  it('replaces the recovery code only after the new one is confirmed, and survives being offline', async () => {
    const { code: old, ring } = await otherPhoneSetUp();
    await unlockSync('tok-a', { passphrase: PASS });
    await prepareNewCode('tok-a');
    const next = (await readPending())!.recoveryCode;
    expect(next).not.toBe(old);
    expect(h.server).toEqual(ring);
    h.offline = true;
    expect(await confirmRecoveryCode('tok-a', await lastGroup())).toBe('waiting');
    h.offline = false;
    expect(await finishPending('tok-a')).toBe('done');
    await expect(unlockWithRecoveryCode(h.server!.keyring, 'user-1', next)).resolves.toBeTruthy();
    expect(await readPending()).toBeNull();
  });
  it('counts a new code as saved when only the answer was lost', async () => {
    await otherPhoneSetUp();
    await unlockSync('tok-a', { passphrase: PASS });
    await prepareNewCode('tok-a');
    const p = (await readPending())!;
    h.server = { keyId: p.keyId, version: 2, keyring: p.keyring };
    expect(await confirmRecoveryCode('tok-a', await lastGroup())).toBe('done');
  });
  it('drops a new code when the keyring changed on another phone', async () => {
    const { ring } = await otherPhoneSetUp();
    await unlockSync('tok-a', { passphrase: PASS });
    await prepareNewCode('tok-a');
    h.server = { ...ring, version: 5 };
    await expect(confirmRecoveryCode('tok-a', await lastGroup())).rejects.toThrow('not saved');
    expect(await readPending()).toBeNull();
  });
});

describe('turning off and deleting', () => {
  it('turning off keeps the key and forgets an unfinished setup, so nothing turns it back on', async () => {
    await otherPhoneSetUp();
    await unlockSync('tok-a', { passphrase: PASS });
    await prepareNewCode('tok-a');
    await turnOffSync();
    expect(h.disabled).toEqual([false]);
    expect(await readKey()).not.toBeNull();
    expect(await readPending()).toBeNull();
    await turnOnSync();
    expect(h.started).toHaveLength(2);
  });
  it('deleting the cloud copy removes the key, but not when the server could not be told', async () => {
    await otherPhoneSetUp();
    await unlockSync('tok-a', { passphrase: PASS });
    h.offline = true;
    await expect(deleteCloudCopy()).rejects.toThrow();
    expect(await readKey()).not.toBeNull();
    h.offline = false;
    await deleteCloudCopy();
    expect(h.disabled).toEqual([true]);
    expect(await readKey()).toBeNull();
    // A new cloud copy does not start with photo sync on.
    expect(h.media).toBe(1);
  });
});
