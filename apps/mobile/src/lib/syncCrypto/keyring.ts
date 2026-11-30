/**
 * The keyring: the random data key wrapped twice, by the passphrase and by the recovery code. The server stores it and never holds a key.
 * Whatever comes back from the server is untrusted: it is checked in full before any key derivation runs.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { deriveKeyWith, secureRandomBytes, type ScryptParams } from '../backup/crypto';
import { fromBase64, MIN_PASSPHRASE_LENGTH, toBase64 } from '../backup/format';
import { check, isKeyId, isUserId, utf8 } from './encoding';
import { SyncCryptoError } from './errors';
import { checkUnlocked, KEY_BYTES, type UnlockedKey } from './keys';
import { formatRecoveryCode, parseRecoveryCode, RECOVERY_BYTES } from './recoveryCode';

type SlotName = 'pass' | 'rec';
/** How far the slow key derivation has got, from 0 to 1, for the screen. */
export type Progress = (done: number) => void;
export type KeySlot = { salt: string; nonce: string; ct: string };
export type Keyring = { v: 1; keyId: string; kdf: { name: 'scrypt'; pass: ScryptParams; rec: ScryptParams }; pass: KeySlot; rec: KeySlot };

const KEYRING_VERSION = 1;
const SALT_BYTES = 16;
const NONCE_BYTES = 24;
const KEY_ID_BYTES = 16;
const SEALED_BYTES = KEY_BYTES + 16;
/**
 * The cost used for new slots, which is also the least accepted: a server that lowers it must not get a cheaper wrap out of a phone. The
 * recovery code is 128 random bits, so its cost can be low.
 */
export const KDF_MIN: Record<SlotName, ScryptParams> = { pass: { N: 2 ** 15, r: 8, p: 1 }, rec: { N: 2 ** 12, r: 8, p: 1 } };
/** The most accepted (128 MiB at r=8), so a server cannot make a phone run out of memory. Raising a default past it locks out older apps. */
export const KDF_MAX_N = 2 ** 17;

const bad = (): never => { throw new SyncCryptoError('bad-keyring'); };

/** A plain object with exactly these keys. */
function shape(v: unknown, keys: string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return bad();
  const own = Object.keys(v);
  if (own.length !== keys.length || !keys.every((k) => own.includes(k))) return bad();
  return v as Record<string, unknown>;
}

function params(v: unknown, slot: SlotName): ScryptParams {
  const { N, r, p } = shape(v, ['N', 'r', 'p']);
  const min = KDF_MIN[slot];
  if (typeof N !== 'number' || !Number.isInteger(Math.log2(N)) || N < min.N || N > KDF_MAX_N || r !== min.r || p !== min.p) return bad();
  return { N, r: min.r, p: min.p };
}

/** Base64 of exactly `bytes` bytes. The length is checked before decoding, so a huge string costs nothing. */
function field(v: unknown, bytes: number): string {
  if (typeof v !== 'string' || v.length !== Math.ceil(bytes / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(v)) return bad();
  const decoded = fromBase64(v);
  if (decoded.length !== bytes || toBase64(decoded) !== v) return bad();
  return v;
}

function slot(v: unknown): KeySlot {
  const s = shape(v, ['salt', 'nonce', 'ct']);
  return { salt: field(s.salt, SALT_BYTES), nonce: field(s.nonce, NONCE_BYTES), ct: field(s.ct, SEALED_BYTES) };
}

/** Checks a keyring from the server and returns a clean copy. */
export function parseKeyring(raw: unknown): Keyring {
  const version = (raw as { v?: unknown } | null | undefined)?.v;
  if (typeof version === 'number' && Number.isInteger(version) && version > KEYRING_VERSION) throw new SyncCryptoError('newer-version');
  const k = shape(raw, ['v', 'keyId', 'kdf', 'pass', 'rec']);
  const kdf = shape(k.kdf, ['name', 'pass', 'rec']);
  if (k.v !== KEYRING_VERSION || !isKeyId(k.keyId) || kdf.name !== 'scrypt') return bad();
  return { v: 1, keyId: k.keyId, kdf: { name: 'scrypt', pass: params(kdf.pass, 'pass'), rec: params(kdf.rec, 'rec') }, pass: slot(k.pass), rec: slot(k.rec) };
}

const wrapAad = (userId: string, name: SlotName, keyId: string) => utf8(`myto-sync-key|1|${userId}|${name}|${keyId}`);

/** A new salt and nonce every time, so a wrapping key and nonce are never used twice. */
async function wrap(key: UnlockedKey, name: SlotName, secret: string | Uint8Array, cost: ScryptParams, onProgress?: Progress): Promise<KeySlot> {
  const salt = await secureRandomBytes(SALT_BYTES);
  const nonce = await secureRandomBytes(NONCE_BYTES);
  const kek = await deriveKeyWith(secret, salt, cost, onProgress);
  const ct = xchacha20poly1305(kek, nonce, wrapAad(key.userId, name, key.keyId)).encrypt(key.key);
  kek.fill(0);
  return { salt: toBase64(salt), nonce: toBase64(nonce), ct: toBase64(ct) };
}

async function unwrap(ring: Keyring, userId: string, name: SlotName, secret: string | Uint8Array, onProgress?: Progress): Promise<UnlockedKey> {
  check(isUserId(userId));
  const s = ring[name];
  const kek = await deriveKeyWith(secret, fromBase64(s.salt), ring.kdf[name], onProgress);
  try {
    return { userId, keyId: ring.keyId, key: xchacha20poly1305(kek, fromBase64(s.nonce), wrapAad(userId, name, ring.keyId)).decrypt(fromBase64(s.ct)) };
  } catch {
    throw new SyncCryptoError('wrong-secret');
  } finally { kek.fill(0); }
}

/** Counted in characters after normalising, so an emoji is one. */
export const isPassphraseLongEnough = (passphrase: string) => [...passphrase.normalize('NFKC')].length >= MIN_PASSPHRASE_LENGTH;
function checkPassphrase(passphrase: string) {
  if (!isPassphraseLongEnough(passphrase)) throw new SyncCryptoError('weak-passphrase');
}

/** A new cloud copy: a new data key and key id, wrapped by the passphrase and a new recovery code. Show the code once; it is not kept. */
export async function createKeyring(userId: string, passphrase: string, onProgress?: Progress): Promise<{ keyring: Keyring; recoveryCode: string; key: UnlockedKey }> {
  check(isUserId(userId));
  checkPassphrase(passphrase);
  const keyId = Array.from(await secureRandomBytes(KEY_ID_BYTES), (b) => b.toString(16).padStart(2, '0')).join('');
  const key: UnlockedKey = { userId, keyId, key: await secureRandomBytes(KEY_BYTES) };
  const code = await secureRandomBytes(RECOVERY_BYTES);
  // The two derivations as one bar, each as long as its cost.
  const share = KDF_MIN.pass.N / (KDF_MIN.pass.N + KDF_MIN.rec.N);
  const keyring: Keyring = {
    v: 1, keyId, kdf: { name: 'scrypt', pass: { ...KDF_MIN.pass }, rec: { ...KDF_MIN.rec } },
    pass: await wrap(key, 'pass', passphrase, KDF_MIN.pass, onProgress && ((x) => onProgress(x * share))),
    rec: await wrap(key, 'rec', code, KDF_MIN.rec, onProgress && ((x) => onProgress(share + x * (1 - share)))),
  };
  return { keyring, recoveryCode: formatRecoveryCode(code), key };
}

export async function unlockWithPassphrase(keyring: unknown, userId: string, passphrase: string, onProgress?: Progress): Promise<UnlockedKey> {
  return unwrap(parseKeyring(keyring), userId, 'pass', passphrase, onProgress);
}

export async function unlockWithRecoveryCode(keyring: unknown, userId: string, recoveryCode: string, onProgress?: Progress): Promise<UnlockedKey> {
  const ring = parseKeyring(keyring);
  return unwrap(ring, userId, 'rec', parseRecoveryCode(recoveryCode), onProgress);
}

/** The keyring to rewrap, refused when the unlocked key belongs to another cloud copy (this one would then never open it). */
function ownRing(keyring: unknown, key: UnlockedKey): Keyring {
  checkUnlocked(key);
  const ring = parseKeyring(keyring);
  if (ring.keyId !== key.keyId) throw new SyncCryptoError('key-changed');
  return ring;
}

/** Rewraps the passphrase slot only; no item is encrypted again. */
export async function changePassphrase(keyring: unknown, key: UnlockedKey, passphrase: string, onProgress?: Progress): Promise<Keyring> {
  const ring = ownRing(keyring, key);
  checkPassphrase(passphrase);
  // parseKeyring holds the stored cost at or above the default, so keeping it never lowers it
  return { ...ring, pass: await wrap(key, 'pass', passphrase, ring.kdf.pass, onProgress) };
}

/** Replaces the recovery code; the old one no longer opens the returned keyring. */
export async function changeRecoveryCode(keyring: unknown, key: UnlockedKey): Promise<{ keyring: Keyring; recoveryCode: string }> {
  const ring = ownRing(keyring, key);
  const code = await secureRandomBytes(RECOVERY_BYTES);
  return { keyring: { ...ring, rec: await wrap(key, 'rec', code, ring.kdf.rec) }, recoveryCode: formatRecoveryCode(code) };
}
