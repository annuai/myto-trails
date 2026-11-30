// The phone's files behind the small interfaces of blobs.ts. The only part of syncCrypto that touches expo-file-system.

import { File, FileMode } from 'expo-file-system';
import type { ByteReader } from '../backup/stream';
import type { ByteSink } from './blobs';

/** Opens a file for reading for the length of `fn`. */
export async function withSource<T>(uri: string, fn: (source: ByteReader) => Promise<T>): Promise<T> {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try { return await fn({ read: (n) => handle.readBytes(n) }); } finally { handle.close(); }
}

/** Writes beside the destination and moves the file there on commit, so a half-written or unverified file never appears under its name. */
export function fileSink(destination: File): ByteSink {
  const part = new File(`${destination.uri}.part`);
  part.create({ overwrite: true });
  const handle = part.open(FileMode.WriteOnly);
  let open = true;
  const close = () => { if (open) { open = false; handle.close(); } };
  return {
    write: (b) => handle.writeBytes(b),
    commit: async () => { close(); await part.move(destination, { overwrite: true }); },
    discard: () => { close(); if (part.exists) part.delete(); },
  };
}
