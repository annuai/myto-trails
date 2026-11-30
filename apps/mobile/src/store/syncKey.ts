// Encrypted sync's secrets on this phone, in the Keychain / Keystore: the unlocked data key, and a setup the rider has not finished.

import { sha256 } from '@noble/hashes/sha2.js';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { fromBase64, toBase64 } from '@/lib/backup/format';
import type { UnlockedKey } from '@/lib/syncCrypto';
import { useAuth } from '@/store/auth';
import { keychainStorage } from '@/store/authStorage';
import { useMediaQueue } from '@/store/mediaQueue';
import { resetSync } from '@/store/sync';
import { useSyncLocal } from '@/store/syncLocal';

const KEY = 'myto-sync-key';
const PENDING = 'myto-sync-pending';

/**
 * A new keyring whose recovery code the rider has not yet been seen to keep, or that has not reached the server. It is kept here until
 * then, so closing the app never loses the code. `new`: a new cloud copy (`key` is its data key, base64). `code`: a replacement
 * recovery code for the keyring read at `ifVersion`.
 */
export type PendingSetup = { userId: string; keyId: string; keyring: Record<string, unknown>; recoveryCode: string; confirmed: boolean } & (
  | { kind: 'new'; key: string }
  | { kind: 'code'; ifVersion: number }
);

// The web test build has no Keychain; memory only, so a data key is never written to localStorage.
const memory = new Map<string, string>();
// AFTER_FIRST_UNLOCK: the recording task wakes the app on a locked phone, and sync may run then. THIS_DEVICE_ONLY: otherwise the data key
// and the recovery code travel in the phone's backups, and whoever restores one can open the cloud copy. An item saved before is moved
// over when it is next read. A read that fails anyway gives null, which every caller reads as "locked".
const vault = Platform.OS === 'web'
  ? {
    getItem: async (k: string) => memory.get(k) ?? null,
    setItem: async (k: string, v: string) => { memory.set(k, v); },
    removeItem: async (k: string) => { memory.delete(k); },
  }
  : keychainStorage(SecureStore, () => {}, SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);

/**
 * Ties a stored secret to the sign-in that saved it. The auth store holds no rider id, so without this a key left behind (a delete that
 * failed, a sign-in over another account) could be used for whoever is signed in next. The token itself is not copied.
 */
const sessionOf = (token: string) => toBase64(sha256(new TextEncoder().encode(token)));

async function write(name: string, token: string, value: object): Promise<void> {
  const check = () => { if (useAuth.getState().token !== token) throw new Error('You were signed out. Sign in and try again.'); };
  check();
  await vault.setItem(name, JSON.stringify({ ...value, session: sessionOf(token) }));
  // Signed out while the write was on its way: nothing may stay behind.
  if (useAuth.getState().token !== token) await vault.removeItem(name);
  check();
}

/** The stored value, when it was saved by the current sign-in. Null when signed out, absent, damaged or unreadable. */
async function read<T>(name: string): Promise<T | null> {
  const token = useAuth.getState().token;
  if (!token) return null;
  const raw = await vault.getItem(name);
  if (!raw) return null;
  try {
    const { session, ...value } = JSON.parse(raw) as { session?: string };
    return session === sessionOf(token) && useAuth.getState().token === token ? (value as T) : null;
  } catch { return null; }
}

/** Keeps the unlocked data key. `token` is the sign-in it was unlocked under. */
export const saveKey = (k: UnlockedKey, token: string) => write(KEY, token, { userId: k.userId, keyId: k.keyId, key: toBase64(k.key) });

/** The signed-in rider's unlocked data key; null when locked, signed out or unreadable. */
export async function readKey(): Promise<UnlockedKey | null> {
  // Read only to move an unfinished setup saved the old way out of backups: its own readers run only while a sync screen is open.
  void vault.getItem(PENDING);
  const s = await read<{ userId: string; keyId: string; key: string }>(KEY);
  return s ? { userId: s.userId, keyId: s.keyId, key: fromBase64(s.key) } : null;
}

export const savePending = (p: PendingSetup, token: string) => write(PENDING, token, p);
export const readPending = () => read<PendingSetup>(PENDING);
export const clearPending = () => vault.removeItem(PENDING);

/** Deletes the key and any unfinished setup. Never throws: leaving an account must not fail here, and a key left behind is bound to that sign-in. */
export async function forgetSyncKey(): Promise<void> {
  await Promise.all([KEY, PENDING].map(async (k) => { try { await vault.removeItem(k); } catch { /* bound to the old sign-in */ } }));
}

/** Sync as if it had never been turned on, for leaving the account: the phone keeps its own data. */
export async function forgetSync(): Promise<void> {
  resetSync();
  // Photo sync is off again: the next account did not ask for it.
  useMediaQueue.getState().reset();
  // Fields carried through for this account's cloud copy must not be sent up under the next account.
  useSyncLocal.setState({ unknownSettings: {}, carry: {}, removed: {} });
  await forgetSyncKey();
}
