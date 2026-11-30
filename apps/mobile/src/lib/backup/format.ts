// The backup file's format: its envelope, version, passphrase rules, errors and base64 helpers.

import type { Todo } from '../todos';
import type { DocPhoto } from '../localMedia/types';
import type { JournalEntry } from '../journalEntries';
import type { LegacyRoute } from '@/lib/tripMigrate';
import type { FuelSetting } from '@/lib/fuelCost';
import type { Ride } from '@/store/rides';
import type { Trip } from '@/store/trips';
import type { Contact, Licence, Medical, Vehicle } from '@/store/profile';
import type { PlaceKind, SavedPlace } from '@/store/placesCore';

/** The format name written into every backup. */
export const FORMAT = 'myto-backup';
/**
 * New optional keys in `Snapshot` are added without a bump (older files simply lack them). Bump, with a `migrate` step, only for a
 * change old files cannot meet: the stream reader (import.ts) refuses any version but this one, so a bump makes older files unimportable.
 */
export const CURRENT_VERSION = 3;
/** The shortest passphrase accepted. */
export const MIN_PASSPHRASE_LENGTH = 10;
/** The file extension of a backup. */
export const FILE_EXTENSION = 'myto';

/** What the file says about itself in the clear. Everything else is inside `ciphertext`. */
export type Envelope = { format: typeof FORMAT; version: number; createdAt: string; ciphertext: string };

/** Everything a backup restores. Never holds the sign-in token, offline trail packs or the quote queue. */
export type Snapshot = {
  licence?: Licence; vehicle?: Vehicle; contacts: Contact[]; medical: Medical;
  photos: DocPhoto[]; todos: Todo[]; rides: Ride[];
  /** Ride journal entries (notes, voice, photos). Their files are in `journalFiles`. */
  journal: JournalEntry[];
  /** Titles the rider gave journals, by journal key. Backups made before titles existed have none. */
  journalTitles?: Record<number, string>;
  /** Saved routes, in older backups only: read to convert their trips, never written (`lib/tripMigrate`). */
  routes?: LegacyRoute[];
  /** Trips. Backups made before they existed have none. */
  trips?: Trip[];
  /** Mileage and petrol price by date, for the fuel logs. Backups made before they existed have none. */
  fuel?: FuelSetting[];
  /** Chosen bike, when the app stores one on the phone. */
  bike?: unknown;
  /**
   * Home and Work, and the rides in a row that ended away from each. They never leave the phone except inside this encrypted file.
   * Like the auto-end and battery saver switches, backups made before they existed have none, and the phone keeps its own.
   */
  places?: { home?: SavedPlace; work?: SavedPlace; endStrikes: Record<PlaceKind, number> };
  rideSwitches?: { autoEnd: boolean; batterySaver: boolean };
};
/** Plaintext inside the ciphertext. `photoFiles` maps a photo id to its JPEG as base64; `journalFiles` maps `photo:<id>` or `voice:<id>` to the file as base64. */
export type BackupPayload = Snapshot & { photoFiles: Record<string, string>; journalFiles: Record<string, string> };

/** One photo or voice file of a backup: `doc` is a document photo, the others belong to the ride journal. */
export type BackupFile = { kind: 'doc' | 'photo' | 'voice'; id: string; b64: string };
/** A backup opened for reading: its data in full, and its files one at a time so they never all sit in memory. */
export type OpenedBackup = { meta: Snapshot; files: () => AsyncGenerator<BackupFile> };

/** Why a backup could not be made or opened. */
export type BackupErrorCode = 'not-a-backup' | 'newer-version' | 'wrong-passphrase' | 'corrupt' | 'apply-failed' | 'weak-passphrase' | 'unreadable-file';

const messages: Record<BackupErrorCode, string> = {
  'not-a-backup': 'This is not a Myto Moto backup file.',
  'newer-version': 'This backup was made by a newer version of Myto Moto. Update the app and try again.',
  'wrong-passphrase': 'Wrong passphrase, or the file is damaged.',
  corrupt: 'The backup file is damaged and cannot be read.',
  'apply-failed': 'Nothing was changed on this phone: the backup could not be applied.',
  'unreadable-file': 'A photo or voice note could not be read, so the backup was not created. Try again, or delete the item that fails.',
  'weak-passphrase': `Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`,
};

/** An error with a code and a message written for the rider. */
export class BackupError extends Error {
  constructor(readonly code: BackupErrorCode) { super(messages[code]); this.name = 'BackupError'; }
}

/** The file name for a backup made at a given time. */
export function backupFileName(now: Date) {
  return `myto-backup-${now.toISOString().slice(0, 10)}.${FILE_EXTENSION}`;
}

/** Reads the clear part of a backup file. Refuses text that is not a backup, or one made by a newer app version. */
export function parseEnvelope(text: string): Envelope {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new BackupError('not-a-backup'); }
  const e = raw as Partial<Envelope> | null;
  if (!e || e.format !== FORMAT || typeof e.version !== 'number' || typeof e.createdAt !== 'string' || typeof e.ciphertext !== 'string') throw new BackupError('not-a-backup');
  if (!Number.isInteger(e.version) || e.version < 1) throw new BackupError('not-a-backup');
  if (e.version > CURRENT_VERSION) throw new BackupError('newer-version');
  return e as Envelope;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_BITS = 6;
const BYTE_BITS = 8;

/** Bytes as base64 text. */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}

/** Base64 text back to bytes. */
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * B64_BITS) / BYTE_BITS));
  let acc = 0, bits = 0, k = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new BackupError('corrupt');
    acc = (acc << B64_BITS) | v; bits += B64_BITS;
    if (bits >= BYTE_BITS) { bits -= BYTE_BITS; out[k++] = (acc >> bits) & 255; acc &= (1 << bits) - 1; }
  }
  return out;
}
