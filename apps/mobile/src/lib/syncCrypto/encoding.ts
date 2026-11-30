// Crockford base32 and the checks on values that go into authenticated context text.

import { isSyncKeyId, isSyncOpaqueId } from '@moto-trails/domain';
import { SyncCryptoError } from './errors';

export const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** Length of a server-visible id: 130 bits of an HMAC. */
export const ID_CHARS = 26;

/** Bytes as Crockford base32, most significant bit first; the last character is padded with zero bits. */
export function toBase32(bytes: Uint8Array): string {
  let out = '', acc = 0, bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += BASE32[(acc >> bits) & 31]; }
    acc &= (1 << bits) - 1;
  }
  return bits ? out + BASE32[(acc << (5 - bits)) & 31] : out;
}

// Context text is joined with `|`, so no field may hold one: otherwise two different (rider, collection, id) sets could spell the same
// text and a sealed value could be moved between them. ASCII only, so no two strings encode to the same bytes.
const USER_ID = /^[\x21-\x7b\x7d\x7e]{1,128}$/;
const COLLECTION = /^[a-z][a-z0-9_]{1,31}$/;

const must = (re: RegExp) => (v: unknown): v is string => typeof v === 'string' && re.test(v);
export const isUserId = must(USER_ID);
export const isCollection = must(COLLECTION);
// ids and key ids: the same checks the server makes
export { isSyncKeyId as isKeyId, isSyncOpaqueId as isOpaqueId };
/** The record version fits the server's smallint. */
export const isVersion = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 32767;

export function check(ok: boolean): void {
  if (!ok) throw new SyncCryptoError('bad-input');
}
export const utf8 = (s: string) => new TextEncoder().encode(s);
