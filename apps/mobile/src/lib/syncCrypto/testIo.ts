// In-memory files for the syncCrypto tests.

import type { ByteReader } from '../backup/stream';
import type { ByteSink } from './blobs';

/** A reader over bytes. `step` caps each read, to act like a file system that returns short reads. */
export const memoryReader = (bytes: Uint8Array, step = Infinity): ByteReader => {
  let at = 0;
  return { read: async (n) => { const out = bytes.slice(at, at + Math.min(n, step)); at += out.length; return out; } };
};

export function memorySink() {
  const chunks: Uint8Array[] = [];
  const state = { committed: false, discarded: false };
  const sink: ByteSink = { write: async (b) => { chunks.push(b.slice()); }, commit: () => { state.committed = true; }, discard: () => { state.discarded = true; chunks.length = 0; } };
  return { sink, state, bytes: () => concat(chunks) };
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((n, c) => n + c.length, 0));
  let o = 0; for (const c of parts) { all.set(c, o); o += c.length; }
  return all;
}
