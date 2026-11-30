// The recovery code: 16 random bytes as 26 base32 characters plus 2 check characters, shown as MYTO- and 7 groups of 4.

import { sha256 } from '@noble/hashes/sha2.js';
import { BASE32, toBase32 } from './encoding';
import { SyncCryptoError } from './errors';

export const RECOVERY_BYTES = 16;
const DATA_CHARS = 26;
const CHECK_CHARS = 2;
const CODE_CHARS = DATA_CHARS + CHECK_CHARS;
const PREFIX = 'MYTO';

/** Catches typing mistakes (all but about 1 in 1,000) before the slow key derivation runs. It protects nothing. */
const checkChars = (bytes: Uint8Array) => toBase32(sha256(bytes)).slice(0, CHECK_CHARS);

/** What the rider typed, reduced to code characters: any case, no spaces or dashes (smart ones too), O read as 0, I and L as 1. */
export const normalizeRecoveryText = (text: string) =>
  text.toUpperCase().replace(/[\s\-‐-―−]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

export function formatRecoveryCode(bytes: Uint8Array): string {
  if (bytes.length !== RECOVERY_BYTES) throw new SyncCryptoError('bad-input');
  const body = toBase32(bytes) + checkChars(bytes);
  return [PREFIX, ...body.match(/.{4}/g)!].join('-');
}

/** The code's bytes. Accepts it with or without the MYTO prefix. */
export function parseRecoveryCode(text: string): Uint8Array {
  const bad = () => new SyncCryptoError('bad-recovery-code');
  let s = normalizeRecoveryText(text);
  const prefix = normalizeRecoveryText(PREFIX);
  // only strip it at the full length: a code body may itself start with these characters
  if (s.length === prefix.length + CODE_CHARS && s.startsWith(prefix)) s = s.slice(prefix.length);
  if (s.length !== CODE_CHARS) throw bad();
  const out = new Uint8Array(RECOVERY_BYTES);
  let acc = 0, bits = 0, at = 0;
  for (const ch of s.slice(0, DATA_CHARS)) {
    const v = BASE32.indexOf(ch);
    if (v < 0) throw bad();
    acc = (acc << 5) | v; bits += 5;
    if (bits >= 8) { bits -= 8; out[at++] = (acc >> bits) & 255; acc &= (1 << bits) - 1; }
  }
  // 26 characters carry two spare bits; set ones mean a mistyped character
  if (acc !== 0 || checkChars(out) !== s.slice(DATA_CHARS)) throw bad();
  return out;
}
