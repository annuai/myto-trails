// The wire format of encrypted sync (`/api/v1/sync/v2`), and the one decision the server makes about a pushed record. The server
// sees collection names, opaque ids, versions, sizes and device ids; `enc` and the keyring are text it cannot read.

import { SYNC_BLOB_CLASSES, SYNC_V2_LIMITS, type SyncBlobClass } from "./limits";
import { isSyncCollection, specOf, type SyncCollection } from "./registry";

type RecordRef = { c: SyncCollection; id: string };

/** One change a phone pushes. `baseSeq` is the `seq` of the server copy it was edited from, or null for a record new to the server. */
export type SyncV2Change = RecordRef & { v: number; baseSeq: number | null } & (
  | { deleted: false; enc: string; blobs: string[] }
  /** On the wire `blobs` may be left out; the server keeps the deleted record's old text and files either way. */
  | { deleted: true; blobs: string[] }
);

/** The body of `POST /sync/v2`, after parsing. */
export type SyncV2Request = {
  deviceId: string;
  keyId: string;
  /** The `cursor` of the last answer, 0 for the first pull. */
  since: number;
  /** A full pull includes this phone's own records and is never asked to resync. Set it on every page of one; `since: 0` implies it. */
  full: boolean;
  limit: number;
  push: SyncV2Change[];
};

/** A record as the server sends it. A tombstone has no ciphertext. */
export type SyncV2Item = RecordRef & { seq: number; v: number; /** The phone that wrote this copy. */ device: string } & (
  | { deleted: false; enc: string; blobs: string[] }
  | { deleted: true }
);

/** The answer for one pushed change, in the order pushed. */
export type SyncV2PushResult = RecordRef & (
  | { status: "accepted"; seq: number }
  /** The server holds a copy other than the one edited: merge with it and push again. */
  | { status: "conflict"; current: SyncV2Item }
  /** The stored record has a newer data version than the change. */
  | { status: "upgrade"; currentV: number }
  | { status: "quota" }
  | { status: "too_large" }
);

/** The answer to `POST /sync/v2`. */
export type SyncV2Response = {
  results: SyncV2PushResult[];
  changes: SyncV2Item[];
  /** Send as the next `since`. */
  cursor: number;
  /** Another page is waiting. */
  more: boolean;
  /** Deletes this phone has not seen were purged. Nothing was pushed or pulled: read the manifest, then do a full pull. */
  resync: boolean;
};

/** Why a whole call is refused (HTTP 400, 409, 409). */
export type SyncV2ErrorCode = "invalid_request" | "key_changed" | "no_keyring";

/** `GET /sync/v2/manifest?after=<seq>`: the live records, oldest change first. Send `next` as `after` until it is null. */
export type SyncV2Manifest = { items: (RecordRef & { seq: number })[]; next: number | null };

/** `GET /sync/v2/keyring` (404 when there is none). The keyring is whatever the phone stored; the server reads only `keyId`. */
export type SyncV2KeyringRecord = { keyId: string; version: number; keyring: Record<string, unknown> };
/** `PUT /sync/v2/keyring`: `ifVersion` 0 creates it; otherwise it is the version read. Answers 409 `version_conflict` or `key_changed`. */
export type SyncV2KeyringPut = { keyring: Record<string, unknown>; keyId: string; ifVersion: number };

/** `POST /sync/v2/blobs/prepare`. `bytes` is the size of the encrypted file. */
export type SyncV2BlobPrepare = { items: { id: string; class: SyncBlobClass; bytes: number }[] };
/** `ready`: already stored. `upload`: PUT the file to `url`, then commit it. */
export type SyncV2BlobPrepared = { id: string } & (
  | { status: "upload"; url: string }
  | { status: "ready" | "over_quota" | "too_large" }
);
export type SyncV2BlobPrepareResponse = { items: SyncV2BlobPrepared[] };
/** `GET /sync/v2/usage`: live records per collection, and file bytes per class against the quota. */
export type SyncV2Usage = { counts: Partial<Record<SyncCollection, number>>; bytes: Record<SyncBlobClass, number>; maxBytes: Record<SyncBlobClass, number> };

/** What the server holds for a record, as far as the decision needs. */
export type SyncV2Head = { seq: number; v: number; deleted: boolean };
export type SyncV2Decision = "accept" | "conflict" | "upgrade" | "quota" | "too_large";

/**
 * Whether the server takes a pushed change. `liveCount` is the rider's records in that collection that are not deleted, counting
 * the ones already accepted in this push. The caller must hold the rider's lock, so `seq` order is commit order.
 */
export function decideV2(stored: SyncV2Head | null, change: SyncV2Change, ctx: { liveCount: number }): SyncV2Decision {
  const spec = specOf(change.c);
  if (!change.deleted && (change.enc.length > SYNC_V2_LIMITS.maxEncChars || change.blobs.length > (spec.blobs?.maxRefs ?? 0))) return "too_large";
  // Before the base check: an app too old for the record cannot merge it, so a conflict would only be sent round again.
  if (stored && change.v < stored.v) return "upgrade";
  if (stored && change.baseSeq !== stored.seq) return "conflict";
  if (!change.deleted && (!stored || stored.deleted) && ctx.liveCount >= spec.quota) return "quota";
  return "accept";
}

/** A parsed body, or what is wrong with it in words for the 400 answer. */
export type SyncParsed<T> = { ok: true; value: T } | { ok: false; error: string };

const DEVICE = /^[A-Za-z0-9._-]{8,64}$/;
const KEY_ID = /^[0-9a-f]{32}$/;
const OPAQUE = /^[A-Z0-9]{26}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** True for an opaque record or file id: 26 capitals and digits. */
export const isSyncOpaqueId = (v: unknown): v is string => typeof v === "string" && OPAQUE.test(v);
/** True for a data key's id: 32 lower-case hex digits. */
export const isSyncKeyId = (v: unknown): v is string => typeof v === "string" && KEY_ID.test(v);

class Bad extends Error {}
const need: (ok: unknown, message: string) => asserts ok = (ok, message) => { if (!ok) throw new Bad(message); };
function parsing<T>(f: () => T): SyncParsed<T> {
  try { return { ok: true, value: f() }; } catch (e) { if (e instanceof Bad) return { ok: false, error: e.message }; throw e; }
}
function object(v: unknown, what: string, fields: string[]): Record<string, unknown> {
  need(typeof v === "object" && v !== null && !Array.isArray(v), `${what} is an object.`);
  for (const k of Object.keys(v)) need(fields.includes(k), `"${k}" is not a field of ${what}.`);
  return v as Record<string, unknown>;
}
const whole = (v: unknown, min: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min;

function parseChange(raw: unknown): SyncV2Change {
  const r = object(raw, "a change", ["c", "id", "v", "baseSeq", "enc", "deleted", "blobs"]);
  const { c, id, v, baseSeq, enc } = r;
  need(isSyncCollection(c), "c is a collection that syncs.");
  need(isSyncOpaqueId(id), "id is 26 capital letters and digits.");
  need(whole(v, 1) && v <= 32767, "v is a version number from 1.");
  need(baseSeq === null || whole(baseSeq, 1), "baseSeq is null or a seq from the server.");
  need(r.deleted === undefined || typeof r.deleted === "boolean", "deleted is true or false.");
  const blobs = r.blobs ?? [];
  need(Array.isArray(blobs) && blobs.length <= SYNC_V2_LIMITS.maxBlobRefs && blobs.every(isSyncOpaqueId), `blobs is a list of at most ${SYNC_V2_LIMITS.maxBlobRefs} file ids.`);
  const head = { c, id, v, baseSeq };
  if (r.deleted === true) {
    need(enc === undefined, "A delete carries no enc.");
    return { ...head, deleted: true, blobs: [...blobs] };
  }
  // The length is judged per record by decideV2, so one big record does not refuse the whole push; the pattern is only run on text that fits.
  need(typeof enc === "string" && enc.length > 0 && (enc.length > SYNC_V2_LIMITS.maxEncChars || BASE64.test(enc)), "enc is base64 text.");
  return { ...head, deleted: false, enc, blobs: [...blobs] };
}

/** Reads the body of `POST /sync/v2`. */
export const parseSyncV2Request = (body: unknown): SyncParsed<SyncV2Request> => parsing(() => {
  const b = object(body, "the body", ["deviceId", "keyId", "since", "full", "limit", "push"]);
  const { deviceId, keyId, since } = b;
  need(typeof deviceId === "string" && DEVICE.test(deviceId), "deviceId is 8 to 64 letters, digits, dot, dash or underscore.");
  need(isSyncKeyId(keyId), "keyId is 32 hex digits.");
  need(whole(since, 0), "since is a cursor from the server, or 0.");
  need(b.full === undefined || typeof b.full === "boolean", "full is true or false.");
  const limit = b.limit ?? SYNC_V2_LIMITS.defaultPull;
  need(whole(limit, 1), "limit is a whole number from 1.");
  const raw = b.push ?? [];
  need(Array.isArray(raw) && raw.length <= SYNC_V2_LIMITS.maxChanges, `push is a list of at most ${SYNC_V2_LIMITS.maxChanges}.`);
  const push = raw.map(parseChange);
  need(new Set(push.map((x) => `${x.c}:${x.id}`)).size === push.length, "A record is pushed once per call.");
  return { deviceId, keyId, since, full: since === 0 || b.full === true, limit: Math.min(limit, SYNC_V2_LIMITS.maxPull), push };
});

/** Reads the body of `PUT /sync/v2/keyring`. */
export const parseSyncV2KeyringPut = (body: unknown): SyncParsed<SyncV2KeyringPut> => parsing(() => {
  const b = object(body, "the body", ["keyring", "ifVersion"]);
  need(typeof b.keyring === "object" && b.keyring !== null && !Array.isArray(b.keyring), "keyring is an object.");
  const keyring = b.keyring as Record<string, unknown>;
  // Characters are at most 3 bytes each here, and a keyring is ASCII; this bounds what is stored without needing an encoder.
  need(JSON.stringify(keyring).length <= SYNC_V2_LIMITS.maxKeyringBytes, "keyring is at most 4 KB.");
  const { keyId } = keyring;
  need(isSyncKeyId(keyId), "keyring.keyId is 32 hex digits.");
  need(whole(b.ifVersion, 0), "ifVersion is the version read, or 0.");
  return { keyring, keyId, ifVersion: b.ifVersion };
});

/** Reads the body of `POST /sync/v2/blobs/prepare`. */
export const parseSyncV2BlobPrepare = (body: unknown): SyncParsed<SyncV2BlobPrepare> => parsing(() => {
  const b = object(body, "the body", ["items"]);
  need(Array.isArray(b.items) && b.items.length <= SYNC_V2_LIMITS.maxPrepare, `items is a list of at most ${SYNC_V2_LIMITS.maxPrepare}.`);
  const items = b.items.map((raw) => {
    const r = object(raw, "a file", ["id", "class", "bytes"]);
    need(isSyncOpaqueId(r.id), "id is 26 capital letters and digits.");
    need(SYNC_BLOB_CLASSES.includes(r.class as SyncBlobClass), "class is track or media.");
    need(whole(r.bytes, 1), "bytes is the size of the file.");
    return { id: r.id, class: r.class as SyncBlobClass, bytes: r.bytes };
  });
  need(new Set(items.map((x) => x.id)).size === items.length, "A file is listed once.");
  return { items };
});
