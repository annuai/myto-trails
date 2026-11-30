// The data key's subkeys, the opaque record ids, and the context text a sealed record is bound to.

import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { check, ID_CHARS, isCollection, isKeyId, isUserId, toBase32, utf8 } from './encoding';

export const KEY_BYTES = 32;

/** The data key once unwrapped. This is the secret the phone keeps in the Keychain. */
export type UnlockedKey = { userId: string; keyId: string; key: Uint8Array };
/** One key per use, so a value sealed for one job never opens in another. */
export type SyncKeys = { userId: string; keyId: string; rec: Uint8Array; blob: Uint8Array; id: Uint8Array; mac: Uint8Array };

export function checkUnlocked(k: UnlockedKey): void {
  check(isUserId(k.userId) && isKeyId(k.keyId) && k.key instanceof Uint8Array && k.key.length === KEY_BYTES);
}

/** HKDF-SHA256 over the data key. Changing a label makes every synced item unreadable. */
export function deriveSyncKeys(unlocked: UnlockedKey): SyncKeys {
  checkUnlocked(unlocked);
  const sub = (use: 'rec' | 'blob' | 'id' | 'mac') => hkdf(sha256, unlocked.key, undefined, utf8(`myto-sync|hkdf|1|${use}`), KEY_BYTES);
  return { userId: unlocked.userId, keyId: unlocked.keyId, rec: sub('rec'), blob: sub('blob'), id: sub('id'), mac: sub('mac') };
}

export const keyedId = (key: Uint8Array, message: Uint8Array) => toBase32(hmac(sha256, key, message)).slice(0, ID_CHARS);

/** The server's name for a record: the same on every phone, and it says nothing about the local id (which holds the creation time). */
export function opaqueId(keys: SyncKeys, collection: string, localId: string): string {
  check(isCollection(collection) && typeof localId === 'string' && localId.length > 0);
  // A lone surrogate encodes to the same bytes as any other, which would give two local ids one server id; encodeURIComponent throws on it.
  try { encodeURIComponent(localId); } catch { check(false); }
  return keyedId(keys.id, utf8(`${collection}|${localId}`));
}

/** What a sealed record is bound to. Every field is checked by the caller to be free of `|`. */
export const recordAad = (k: SyncKeys, collection: string, id: string, v: number) => `myto-sync|r1|${k.userId}|${collection}|${id}|${v}|${k.keyId}`;
