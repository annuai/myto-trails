// How two phones' copies of one record become one. The server cannot read records, so these rules run on the phone, after it has
// decrypted the server's copy. Everything here is pure. See docs/sync-design.md.

import { forkId } from "./legacy";

/** A record's contents: the plain JSON object that is encrypted. */
export type SyncData = Record<string, unknown>;

/** One copy of a record, as a merge rule reads it. */
export type SyncSide = {
  /** The record's data version (see `specOf(collection).v`). */
  v: number;
  /**
   * When it was last edited, in ms: the `updatedAt` inside the encrypted record. A tombstone carries no ciphertext, so a deleted
   * copy from the server has no edit time: pass 0.
   */
  updatedAt: number;
  /** The phone that wrote this copy (`device` on a server item; this phone's own id for the local copy). */
  deviceId: string;
  /** Null when this copy is deleted. */
  data: SyncData | null;
};
/** A copy that is not deleted. */
export type LiveSide = SyncSide & { data: SyncData };

/**
 * `ride`: two different copies are both kept. `lww`: the later edit wins whole. `settings`: the later edit wins field by field.
 * `badges`: nothing earned is ever lost.
 */
export type MergeRule = "ride" | "lww" | "settings" | "badges";

/** What the phone does after merging its changed copy with the server's. */
export type MergeOutcome =
  /** Store the server's copy; nothing to send. */
  | { type: "take-remote" }
  /**
   * Keep the local copy and push it again, with the server copy's `seq` as `baseSeq`. A delete is pushed with the server copy's `v`
   * when that is higher, or the server refuses it.
   */
  | { type: "keep-local" }
  /** Store `side` and push it, with the server copy's `seq` as `baseSeq`. */
  | { type: "merged"; side: LiveSide }
  /** Rides only: store the server's copy under the record's own id, and store `copy` under `copyId` and push it with `baseSeq: null`. */
  | { type: "fork"; copyId: string; copy: LiveSide }
  /** The server's copy was written by a newer app. Keep the local edit unsent and ask the rider to update. */
  | { type: "upgrade" };

/** Same value in, same text out, whatever the order of keys. `undefined` is dropped like JSON does. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as SyncData;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(",")}}`;
}

const isObject = (v: unknown): v is SyncData => typeof v === "object" && v !== null && !Array.isArray(v);
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const cmp = <T extends number | string>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
/** Which copy was written later. Equal times go to the larger device id, so every phone picks the same one. */
const byWriter = (a: SyncSide, b: SyncSide) => cmp(a.updatedAt, b.updatedAt) || cmp(a.deviceId, b.deviceId);
// The content comparison makes the order total: without it two copies with the same time and phone would depend on which came first.
const byRank = (a: SyncSide, b: SyncSide) => byWriter(a, b) || cmp(stableStringify(a.data), stableStringify(b.data));
const later = (a: SyncSide, b: SyncSide) => (byRank(a, b) >= 0 ? a : b);

/**
 * The part every join shares. An edit beats a delete: a tombstone has no edit time to compare (it carries no ciphertext), and
 * bringing a record back is recoverable while dropping an edit is not.
 */
function join(a: SyncSide, b: SyncSide, both: (a: LiveSide, b: LiveSide) => LiveSide): SyncSide {
  const v = Math.max(a.v, b.v);
  if (a.data !== null && b.data !== null) return { ...both(a as LiveSide, b as LiveSide), v };
  const winner = a.data !== null ? a : b.data !== null ? b : later(a, b);
  return { ...winner, v };
}

/** Last writer wins, whole record. */
export const joinLww = (a: SyncSide, b: SyncSide): SyncSide => join(a, b, (x, y) => later(x, y) as LiveSide);

/** Merges two objects key by key; a key both have is settled by `pick`. */
function unionOf<T>(a: Record<string, T>, b: Record<string, T>, pick: (x: T, y: T) => T): Record<string, T> {
  // fromEntries, not assignment: a key named "__proto__" (it can arrive in JSON) must stay an ordinary key.
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => {
    const x = own(a, k), y = own(b, k);
    return [k, x === undefined ? y! : y === undefined ? x : pick(x, y)];
  }));
}
// Fields a newer app added are carried through. Both sides having one is settled by content, which every phone settles the same way.
const larger = (x: unknown, y: unknown) => (stableStringify(x) >= stableStringify(y) ? x : y);

/** A union join: `known` merges the data this rule understands; the record's time and phone are the later writer's. */
function joinFields(a: SyncSide, b: SyncSide, known: (a: SyncData, b: SyncData) => SyncData): SyncSide {
  return join(a, b, (x, y) => {
    const w = byWriter(x, y) >= 0 ? x : y;
    return { ...w, data: { ...unionOf(x.data, y.data, larger), ...known(x.data, y.data) } };
  });
}

/** One synced setting: when it was last changed, and its value. No `v` means it was removed (an alarm switched off). */
export type SettingStamp = { at: number; v?: unknown };
/**
 * The data of the one `settings` record. Keys are listed by `isSyncedSettingKey`. A phone that has never changed a setting must
 * stamp it `at: 0`, or a new phone's defaults would overwrite the rider's choices.
 */
export type SettingsData = { fields: Record<string, SettingStamp> };

const stamps = (d: SyncData): Record<string, SettingStamp> =>
  Object.fromEntries(Object.entries(isObject(d.fields) ? d.fields : {}).filter((e): e is [string, SettingStamp] => isObject(e[1]) && Number.isFinite(e[1].at)));

/** Settings: each field by its own time; a tie is settled by content. */
export const joinSettings = (a: SyncSide, b: SyncSide): SyncSide =>
  joinFields(a, b, (x, y) => ({ fields: unionOf(stamps(x), stamps(y), (p, q) => ((cmp(p.at, q.at) || cmp(stableStringify(p), stableStringify(q))) >= 0 ? p : q)) }));

/** The data of the one `badges` record: each badge with the time it was earned, and the services marked done. */
export type BadgesData = { held: Record<string, number>; services: number };

const earned = (d: SyncData): Record<string, number> =>
  Object.fromEntries(Object.entries(isObject(d.held) ? d.held : {}).filter((e): e is [string, number] => Number.isFinite(e[1])));
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Badges: every badge either phone holds, with its earliest date, and the larger service count. */
export const joinBadges = (a: SyncSide, b: SyncSide): SyncSide =>
  joinFields(a, b, (x, y) => ({ held: unionOf(earned(x), earned(y), Math.min), services: Math.max(count(x.services), count(y.services)) }));

const OTHER_PHONE = " (other phone)";
const sameData = (a: SyncSide, b: SyncSide) => stableStringify(a.data) === stableStringify(b.data);

/**
 * Settles a local change against the server's different copy. Use `resolveConflict` (registry.ts), which picks the rule from the
 * collection. `localId` is the record's own id on the phone.
 */
export function resolveWith(rule: MergeRule, localId: string, local: SyncSide, remote: SyncSide): Exclude<MergeOutcome, { type: "upgrade" }> {
  const classify = (r: SyncSide): Exclude<MergeOutcome, { type: "upgrade" }> => {
    if (r.v === remote.v && sameData(r, remote)) return { type: "take-remote" };
    if (r.v === local.v && sameData(r, local)) return { type: "keep-local" };
    return r.data === null ? { type: "keep-local" } : { type: "merged", side: r as LiveSide };
  };
  const v = Math.max(local.v, remote.v);

  if (rule === "ride" || rule === "lww") {
    // The server holds this phone's own earlier write (the answer to a push was lost, then the rider edited or deleted again).
    // The later local state replaces it; without this a ride forks against itself and a delete is undone.
    if (local.deviceId === remote.deviceId && local.updatedAt >= remote.updatedAt) return classify({ ...local, v });
  }
  if (rule === "ride") {
    if (local.data !== null && remote.data !== null) {
      if (sameData(local, remote) || local.deviceId === remote.deviceId) return { type: "take-remote" };
      // A finished ride is a record of something that happened, so neither phone's copy is overwritten.
      const name = typeof local.data.name === "string" ? local.data.name : "Ride";
      return { type: "fork", copyId: forkId(localId, local.deviceId), copy: { ...local, v, data: { ...local.data, name: `${name}${OTHER_PHONE}`.slice(0, 80) } } };
    }
  }
  const joined = rule === "settings" ? joinSettings : rule === "badges" ? joinBadges : joinLww;
  return classify(joined(local, remote));
}
