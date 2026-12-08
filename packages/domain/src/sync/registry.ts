// Every collection that syncs (v2): its data version, limits, files and merge rule. The collection name is the only thing about a
// record the server can read. Saved custom routes are deliberately not here.

import { SYNC_LIMITS } from "./legacy";
import type { SyncBlobClass } from "./limits";
import { resolveWith, stableStringify, type MergeOutcome, type MergeRule, type SyncData, type SyncSide } from "./merge";

export const SYNC_COLLECTIONS = [
  "ride", "trip", "todo", "fuel", "journal_entry", "journal_title", "contact", "licence", "vehicle", "medical", "bike", "place", "document", "settings", "badges", "saved_place",
] as const;
/** A synced collection's name. */
export type SyncCollection = (typeof SYNC_COLLECTIONS)[number];

/**
 * What is encrypted for one record (before gzip). `localId` is the record's own id on the phone: `from` for fuel, the ride key for a
 * journal title, `home` or `work` for a place, the collection name for a collection with one record (`SINGLETON_COLLECTIONS`).
 */
export type SyncRecordPlain = { localId: string; v: number; updatedAt: number; data: SyncData };

export type SyncCollectionSpec = {
  name: SyncCollection;
  /** The newest data version this build understands. A record above it is read-only here. */
  v: number;
  /** The oldest version that can hold this data. Push with `pushVersion`, not this. */
  versionOf: (data: SyncData) => number;
  /** `recordBytes(data)` of what is encrypted (after any lines or files are taken out). The sealed text must also fit `maxEncChars`. */
  maxRecordBytes: number;
  /** Records that are not deleted, per rider. */
  quota: number;
  /** The files a record may name in `blobs`, or null for none. */
  blobs: { class: SyncBlobClass; maxRefs: number } | null;
  merge: MergeRule;
};

const KB = 1024;
const isObject = (v: unknown): v is SyncData => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// Version 2 of a trip: stops that are located places or carry an imported line. An app that does not know them must not rewrite it.
const TRIP_V2_FIELDS = ["point", "detail", "via", "line"];
const tripVersion = (data: SyncData) =>
  list(data.days).some((d) => isObject(d) && list(d.stops).some((s) => isObject(s) && TRIP_V2_FIELDS.some((f) => s[f] !== undefined))) ? 2 : 1;

const spec = (name: SyncCollection, quota: number, o: Partial<Omit<SyncCollectionSpec, "name" | "quota">> = {}): SyncCollectionSpec =>
  ({ name, quota, v: 1, versionOf: () => 1, maxRecordBytes: 16 * KB, blobs: null, merge: "lww", ...o });

const track = { class: "track", maxRefs: 1 } as const, media = { class: "media", maxRefs: 1 } as const;

/** The rules of every collection. */
export const SYNC_REGISTRY: Readonly<Record<SyncCollection, SyncCollectionSpec>> = {
  ride: spec("ride", SYNC_LIMITS.maxRides, { merge: "ride", blobs: track, maxRecordBytes: 32 * KB }),
  // The one file is the bundle of imported lines (`detachTripLines`). 96 KB of places gzips to well under the sealed limit.
  trip: spec("trip", 200, { v: 2, versionOf: tripVersion, blobs: track, maxRecordBytes: 96 * KB }),
  todo: spec("todo", 1000),
  fuel: spec("fuel", 500),
  journal_entry: spec("journal_entry", 3000, { blobs: media, maxRecordBytes: 32 * KB }),
  journal_title: spec("journal_title", 500),
  contact: spec("contact", 20),
  licence: spec("licence", 1),
  vehicle: spec("vehicle", 1),
  medical: spec("medical", 1),
  bike: spec("bike", 1),
  place: spec("place", 2),
  document: spec("document", 40, { blobs: media }),
  settings: spec("settings", 1, { merge: "settings", maxRecordBytes: 32 * KB }),
  badges: spec("badges", 1, { merge: "badges" }),
  // Places the rider named to go to again (not Home or Work, which are `place`). Same cap as the phone (`MAX_SAVED`).
  saved_place: spec("saved_place", 200),
};

/** Collections that hold one record, whose `localId` is the collection's name. */
export const SINGLETON_COLLECTIONS: readonly SyncCollection[] = ["licence", "vehicle", "medical", "bike", "settings", "badges"];

/** True when the value names a collection that syncs. */
export const isSyncCollection = (v: unknown): v is SyncCollection => typeof v === "string" && (SYNC_COLLECTIONS as readonly string[]).includes(v);
/** A collection's rules. */
export const specOf = (c: SyncCollection): SyncCollectionSpec => SYNC_REGISTRY[c];

/** The version to push a record with: never below the one the server already holds (`knownV`), which it would refuse. */
export const pushVersion = (c: SyncCollection, data: SyncData, knownV = 1): number => Math.max(specOf(c).versionOf(data), knownV);

/** The size `maxRecordBytes` limits: UTF-8 bytes of the stable JSON. Counted by hand because not every phone engine has TextEncoder. */
export function recordBytes(data: unknown): number {
  const s = stableStringify(data);
  let n = 0;
  for (const ch of s) { const c = ch.codePointAt(0)!; n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  return n;
}

/** Settles a changed local record against the server's different copy of it. */
export function resolveConflict(c: SyncCollection, localId: string, local: SyncSide, remote: SyncSide): MergeOutcome {
  // Merging what this build cannot read would drop the newer app's fields.
  if (remote.v > specOf(c).v) return { type: "upgrade" };
  return resolveWith(specOf(c).merge, localId, local, remote);
}

const SETTING_KEYS = new Set([
  "region.unit", "region.home", "route.avoidHighways", "route.avoidTolls", "route.avoidFerries", "route.smallerRoads", "route.allowUnpaved", "appearance.inverted", "appearance.mapTilt",
]);
/**
 * The settings that sync, as keys of `SettingsData.fields`. `notifications.<pref>` and `alarms.<alarm key>` are open-ended.
 * Haptics, speed ticks, spoken directions and the crash and usage consents stay per phone.
 */
export const isSyncedSettingKey = (k: string): boolean => SETTING_KEYS.has(k) || /^(notifications|alarms)\../.test(k);

/** The field of a stored trip record that names the file holding its imported lines. */
export const TRIP_LINES_FIELD = "linesBlob";
/** The imported lines of a trip, kept in one `track` file so a long route does not fill the record. */
export type TripLines = { v: 1; lines: Record<string, unknown> };

const lineKey = (day: SyncData, stop: SyncData) => JSON.stringify([day.id, stop.id]);
const mapStops = (data: SyncData, f: (day: SyncData, stop: SyncData) => SyncData): SyncData =>
  !Array.isArray(data.days) ? data : { ...data, days: data.days.map((d: unknown) => (isObject(d) && Array.isArray(d.stops) ? { ...d, stops: d.stops.map((s: unknown) => (isObject(s) ? f(d, s) : s)) } : d)) };

/**
 * Splits a trip into the record to encrypt and the lines to put in a file (null when it has none). Merge and compare whole trips
 * (after `attachTripLines`); split only what is about to be sealed.
 */
export function detachTripLines(data: SyncData): { data: SyncData; lines: TripLines | null } {
  const lines = new Map<string, unknown>();
  const out = mapStops(data, (day, stop) => {
    if (stop.line === undefined) return stop;
    const key = lineKey(day, stop);
    if (lines.has(key)) return stop; // two stops with one id: the second stays in the record rather than overwrite the first
    lines.set(key, stop.line);
    const { line: _line, ...rest } = stop;
    return rest;
  });
  return lines.size ? { data: out, lines: { v: 1, lines: Object.fromEntries(lines) } } : { data, lines: null };
}

/** Puts a trip's lines back and drops the file reference. */
export function attachTripLines(data: SyncData, lines: TripLines | null): SyncData {
  const { [TRIP_LINES_FIELD]: _ref, ...rest } = data;
  if (!lines) return rest;
  return mapStops(rest, (day, stop) => {
    const key = lineKey(day, stop);
    return stop.line === undefined && Object.prototype.hasOwnProperty.call(lines.lines, key) ? { ...stop, line: lines.lines[key] } : stop;
  });
}
