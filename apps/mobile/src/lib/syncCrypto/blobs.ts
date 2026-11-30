/**
 * Synced files (ride tracks, photos, voice notes, document images). Format: `MYB1`, then the file in 64 KiB chunks, each a frame of
 * nonce (24 bytes) and ciphertext. A chunk is bound to the rider, the blob id, its index and whether it is the last, so chunks cannot be
 * moved, swapped between files, or cut off the end. Only two chunks are in memory at a time.
 */
import { SYNC_V2_LIMITS } from '@moto-trails/domain';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { secureRandomBytes } from '../backup/crypto';
import type { ByteReader, ByteWriter } from '../backup/stream';
import { check, isOpaqueId, utf8 } from './encoding';
import { SyncCryptoError } from './errors';
import { keyedId, type SyncKeys } from './keys';

/**
 * Where a result is written. Nothing written may be used before `commit`: the end of a file is only verified after its earlier chunks have
 * been written, so on any failure `discard` is called instead and must remove what was written.
 */
export type ByteSink = ByteWriter & { commit(): void | Promise<void>; discard(): void | Promise<void> };

export const BLOB_CHUNK_BYTES = 64 * 1024;
const MAGIC = utf8('MYB1');
const MAGIC_BYTES = 4;
const NONCE_BYTES = 24;
const OVERHEAD = NONCE_BYTES + 16;
const FRAME_BYTES = BLOB_CHUNK_BYTES + OVERHEAD;
/** The largest file that syncs, before encryption: the server's limit is on the encrypted file, so the magic and frame overhead come off it. */
export const MAX_BLOB_BYTES = SYNC_V2_LIMITS.maxBlobBytes - MAGIC_BYTES - Math.ceil(SYNC_V2_LIMITS.maxBlobBytes / FRAME_BYTES) * OVERHEAD;

/** The size of the encrypted file, which the server is told before the upload. */
export const encryptedBlobSize = (plainBytes: number) => MAGIC.length + plainBytes + Math.max(1, Math.ceil(plainBytes / BLOB_CHUNK_BYTES)) * OVERHEAD;

/** Exactly `n` bytes, or fewer only at the end of the file. */
async function fill(source: ByteReader, n: number): Promise<Uint8Array> {
  const out = new Uint8Array(n);
  let got = 0;
  while (got < n) {
    const part = await source.read(n - got);
    if (!part.length) break;
    out.set(part, got); got += part.length;
  }
  return out.subarray(0, got);
}

const frameAad = (k: SyncKeys, blobId: string, index: number, final: boolean) => utf8(`myto-blob|1|${k.userId}|${blobId}|${index}|${final ? 1 : 0}`);
const idOf = (k: SyncKeys, digest: Uint8Array) => keyedId(k.mac, digest);

/** The file's server name, from a keyed hash of its contents: equal files get one name, and the server learns nothing from it. */
export async function blobIdOf(keys: SyncKeys, source: ByteReader): Promise<{ blobId: string; bytes: number }> {
  const hash = sha256.create();
  let bytes = 0;
  for (;;) {
    const chunk = await fill(source, BLOB_CHUNK_BYTES);
    bytes += chunk.length;
    if (bytes > MAX_BLOB_BYTES) throw new SyncCryptoError('too-large');
    hash.update(chunk);
    if (chunk.length < BLOB_CHUNK_BYTES) return { blobId: idOf(keys, hash.digest()), bytes };
  }
}

async function intoSink<T>(sink: ByteSink, work: () => Promise<T>): Promise<T> {
  try {
    const result = await work();
    await sink.commit();
    return result;
  } catch (e) {
    // the first failure is the one worth reporting
    try { await sink.discard(); } catch { /* nothing more to do */ }
    throw e;
  }
}

/** Encrypts a file whose id came from `blobIdOf`. Returns the encrypted size. */
export function encryptBlob(keys: SyncKeys, blobId: string, source: ByteReader, sink: ByteSink): Promise<{ bytes: number }> {
  return intoSink(sink, async () => {
    check(isOpaqueId(blobId));
    const hash = sha256.create();
    await sink.write(MAGIC.slice());
    let plain = 0, bytes = MAGIC.length;
    let chunk = await fill(source, BLOB_CHUNK_BYTES);
    for (let index = 0; ; index++) {
      // read ahead: only the next read tells whether this chunk is the last
      const next = chunk.length === BLOB_CHUNK_BYTES ? await fill(source, BLOB_CHUNK_BYTES) : new Uint8Array(0);
      const final = next.length === 0;
      plain += chunk.length;
      if (plain > MAX_BLOB_BYTES) throw new SyncCryptoError('too-large');
      hash.update(chunk);
      // a random 24-byte nonce per frame, so encrypting the same file again never repeats one
      const nonce = await secureRandomBytes(NONCE_BYTES);
      const frame = new Uint8Array(chunk.length + OVERHEAD);
      frame.set(nonce);
      frame.set(xchacha20poly1305(keys.blob, nonce, frameAad(keys, blobId, index, final)).encrypt(chunk), NONCE_BYTES);
      await sink.write(frame);
      bytes += frame.length;
      if (final) break;
      chunk = next;
    }
    // A file edited between naming and reading would be stored under the wrong name, and every phone would refuse it.
    if (idOf(keys, hash.digest()) !== blobId) throw new SyncCryptoError('file-changed');
    return { bytes };
  });
}

/** Decrypts a downloaded file into `sink`, committing only when every chunk, the end and the contents' name have been verified. */
export function decryptBlob(keys: SyncKeys, blobId: string, source: ByteReader, sink: ByteSink): Promise<{ bytes: number }> {
  return intoSink(sink, async () => {
    check(isOpaqueId(blobId));
    const corrupt = () => new SyncCryptoError('corrupt');
    const magic = await fill(source, MAGIC.length);
    if (magic.length !== MAGIC.length || !MAGIC.every((b, i) => magic[i] === b)) throw corrupt();
    const hash = sha256.create();
    let bytes = 0;
    let frame = await fill(source, FRAME_BYTES);
    for (let index = 0; ; index++) {
      if (frame.length < OVERHEAD) throw corrupt();
      const next = frame.length === FRAME_BYTES ? await fill(source, FRAME_BYTES) : new Uint8Array(0);
      const final = next.length === 0;
      let chunk: Uint8Array;
      try {
        chunk = xchacha20poly1305(keys.blob, frame.slice(0, NONCE_BYTES), frameAad(keys, blobId, index, final)).decrypt(frame.slice(NONCE_BYTES));
      } catch { throw corrupt(); }
      bytes += chunk.length;
      if (bytes > MAX_BLOB_BYTES) throw new SyncCryptoError('too-large');
      hash.update(chunk);
      await sink.write(chunk);
      if (final) break;
      frame = next;
    }
    if (idOf(keys, hash.digest()) !== blobId) throw corrupt();
    return { bytes };
  });
}
