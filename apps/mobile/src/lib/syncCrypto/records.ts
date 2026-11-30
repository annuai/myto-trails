// One synced record: stable JSON, gzipped, sealed under a context that pins it to its rider, collection, id, version and key.

import { SYNC_V2_LIMITS } from '@moto-trails/domain';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { secureRandomBytes } from '../backup/crypto';
import { fromBase64, toBase64 } from '../backup/format';
import { stable } from '../sync/syncCore';
import { check, isCollection, isOpaqueId, isVersion, utf8 } from './encoding';
import { SyncCryptoError } from './errors';
import { opaqueId, recordAad, type SyncKeys } from './keys';

/** What is inside a sealed record. */
export type RecordPlain = { localId: string; v: number; updatedAt: number; data: Record<string, unknown> };
/** A record as the server sees it. */
export type SealedRecord = { c: string; id: string; v: number; enc: string };

/** The longest `enc` the server stores. */
export const MAX_ENC_CHARS: number = SYNC_V2_LIMITS.maxEncChars;
/** The most a record may unpack to, so a small blob cannot unpack into the phone's whole memory. */
export const MAX_RECORD_PLAIN_BYTES = 1024 * 1024;
const NONCE_BYTES = 24;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isTime = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export async function sealRecord(keys: SyncKeys, collection: string, record: RecordPlain): Promise<SealedRecord> {
  const { localId, v, updatedAt, data } = record;
  check(isVersion(v) && isTime(updatedAt) && isObject(data));
  const id = opaqueId(keys, collection, localId);
  const json = strToU8(stable({ localId, v, updatedAt, data }));
  if (json.length > MAX_RECORD_PLAIN_BYTES) throw new SyncCryptoError('too-large');
  const nonce = await secureRandomBytes(NONCE_BYTES);
  const sealed = xchacha20poly1305(keys.rec, nonce, utf8(recordAad(keys, collection, id, v))).encrypt(gzipSync(json));
  const framed = new Uint8Array(NONCE_BYTES + sealed.length);
  framed.set(nonce); framed.set(sealed, NONCE_BYTES);
  const enc = toBase64(framed);
  if (enc.length > MAX_ENC_CHARS) throw new SyncCryptoError('too-large');
  return { c: collection, id, v, enc };
}

/** Unpacks gzip, refusing more than the limit. gzip states its unpacked size in its last four bytes, and fflate allocates that much. */
function unpack(zipped: Uint8Array): Uint8Array {
  if (zipped.length < 18 || zipped[0] !== 31 || zipped[1] !== 139) throw new SyncCryptoError('corrupt');
  const size = new DataView(zipped.buffer, zipped.byteOffset + zipped.length - 4, 4).getUint32(0, true);
  if (size > MAX_RECORD_PLAIN_BYTES) throw new SyncCryptoError('too-large');
  // A stated size that is too small makes fflate fail or cut the text short; a cut JSON object does not parse.
  return gunzipSync(zipped, { out: new Uint8Array(size) });
}

/** Opens a record from the server. Throws unless it is authentic for exactly this envelope. */
export function openRecord(keys: SyncKeys, sealed: SealedRecord): RecordPlain {
  const corrupt = () => new SyncCryptoError('corrupt');
  const { c, id, v, enc } = sealed ?? ({} as Partial<SealedRecord>);
  if (!isCollection(c) || !isOpaqueId(id) || !isVersion(v) || typeof enc !== 'string' || enc.length > MAX_ENC_CHARS) throw corrupt();
  let plain: unknown;
  try {
    const framed = fromBase64(enc);
    const zipped = xchacha20poly1305(keys.rec, framed.slice(0, NONCE_BYTES), utf8(recordAad(keys, c, id, v))).decrypt(framed.slice(NONCE_BYTES));
    plain = JSON.parse(strFromU8(unpack(zipped)));
  } catch (e) {
    throw e instanceof SyncCryptoError ? e : corrupt();
  }
  // The id is derived from the local id, so a record that names another local id than its envelope would overwrite the wrong item.
  if (!isObject(plain) || typeof plain.localId !== 'string' || plain.v !== v || !isTime(plain.updatedAt) || !isObject(plain.data)) throw corrupt();
  let expected: string;
  try { expected = opaqueId(keys, c, plain.localId); } catch { throw corrupt(); }
  if (expected !== id) throw corrupt();
  return { localId: plain.localId, v, updatedAt: plain.updatedAt as number, data: plain.data };
}
