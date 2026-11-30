// What the media queue needs from the phone's files and network. `mediaDevice.ts` is the phone; tests keep files in memory.

import type { ByteReader } from '@/lib/backup/stream';
import type { ByteSink } from '@/lib/syncCrypto';

/** A journal photo or voice note, or a document photo, by the id its file is named after. */
export type MediaRef = { kind: 'photo' | 'voice' | 'doc'; id: string };

/** A scratch file in the cache: encrypted on its way up or down, or being decrypted. */
export type TempFile = { uri: string; sink(): ByteSink; remove(): void };

export type MediaDevice = {
  /** Size and date of the phone's file, or null when it is not here. It changes whenever the file does. */
  stamp(ref: MediaRef): string | null;
  /** The file to send: the phone's own, or for a large photo a smaller JPEG staged beside it (and reused). Never changes the original. */
  outgoing(ref: MediaRef, stamp: string): Promise<string>;
  /** Removes the staged smaller copy. */
  dropOutgoing(ref: MediaRef): void;
  read<T>(uri: string, fn: (source: ByteReader) => Promise<T>): Promise<T>;
  temp(name: string): TempFile;
  /** Sends a file to a signed address, from storage, not from memory. Throws unless the answer is 2xx. */
  put(url: string, uri: string, signal: AbortSignal): Promise<void>;
  get(url: string, uri: string, signal: AbortSignal): Promise<void>;
  /**
   * Moves a downloaded file into place, only if the phone's file is still as `expected` (null: absent). Synchronous, so nothing can
   * write the file between the check and the move.
   */
  place(from: TempFile, ref: MediaRef, expected: string | null): boolean;
  /** Removes transfer scratch files, left behind when the app was closed mid-way. */
  clearTemp(): void;
  /** Removes those and the staged copies (readable photos must not outlive the switch or the account). */
  clearAll(): void;
};

/** `wifi`: Wi-Fi or cable that is not metered. A phone's hotspot counts as `other` where the system says it is metered. */
export type Network = 'wifi' | 'other' | 'none' | 'unknown';
