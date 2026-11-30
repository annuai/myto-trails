/**
 * The pure state of encrypted sync (docs/sync-design.md): what the server last had, what is waiting, and which missing items may be
 * believed as deletes. `runSyncV2.ts` does the network, the encryption and the stores.
 */
import { SINGLETON_COLLECTIONS, type SyncCollection } from '@moto-trails/domain';
import type { Binding } from './binding';
import { MASS_DELETE_MIN, hashOf, type SyncState } from './syncCore';

/** What was last agreed with the server for a record. */
export type Base = {
  /** Hash of the server's copy as the store holds it; '' when the local copy must count as changed. */
  hash: string;
  /** The server's `seq` of that copy; 0 when the server is not known to hold it. */
  seq: number;
  opaqueId: string;
  /** The record's data version. Above this build's, the record is read-only here. */
  v: number;
  /** A change went up and no answer came back: the server may hold it. */
  sent?: true;
  /** The file the record names. */
  blob?: string;
  /** The edit time sealed in that copy: what a write that is not the rider's own (`DirtyV2.derived`) is dated. */
  at?: number;
  /** Carried over from plaintext sync and not yet seen in the cloud copy: the time (ms) plaintext sync last agreed on it. */
  legacy?: number;
  /** A carried-over record the first pull did meet but could not apply. */
  seen?: true;
  /** A resync found it gone from the cloud and did not believe that: it stays on this phone and is only sent again when edited. */
  gone?: true;
};
/** A record changed on this phone and not yet sent. `hash` keeps the first time a change was seen, for stores with no edit time. */
export type DirtyV2 = {
  updatedAt: number; deleted: boolean; hash?: string; /** Refused for room: not sent again before this time. */ retryAt?: number;
  /** Only a file's name was written, by sync itself. Not an edit: it loses to anything another phone did, a delete included. */
  derived?: true;
  /** A delete the rider made (or plaintext sync had already believed): never held back as a store that failed to load. */
  meant?: true;
  /** The copy plaintext sync last agreed on, going up for the first time. While untouched it gives way to a delete made elsewhere, as it would have had the first pull met that delete. */
  carried?: true;
};

/** The bookkeeping of encrypted sync for one cloud copy (one rider, one data key). Keys of `baseline` and `dirty` are `collection:localId`. */
export type V2State = {
  userId: string;
  keyId: string;
  /** `since` for the next call. */
  cursor: number;
  /** A full pull is in progress. */
  full: boolean;
  /** The first full pull has finished. Until then nothing is sent and nothing missing counts as deleted. */
  joined: boolean;
  /** The next round compares the baseline with the server's manifest and pulls everything again. */
  resyncDue: boolean;
  /** A full pull outlived its round: the next compares the baseline with the manifest. */
  checkDue: boolean;
  /** A record could not be applied (its file was not there): the next round pulls again from this seq. */
  retry: number | null;
  retryFull: boolean;
  /** The collections this phone had bindings for. A new one means records were skipped, so everything is pulled again. */
  bound: string[];
  baseline: Record<string, Base>;
  dirty: Record<string, DirtyV2>;
  /** The server refused the key: the cloud copy was reset or removed. Nothing is changed until the rider unlocks again. */
  problem: 'key_changed' | 'no_keyring' | null;
  blocked: 'quota' | null;
  /** Items too large to sync. */
  skipped: number;
  /** Server records (`collection:opaqueId`) this phone could not open. */
  unreadable: string[];
  /** Missing items the last scan or resync would not believe as deletes. */
  held: number;
};

export const initialV2 = (userId: string, keyId: string): V2State => ({
  userId, keyId, cursor: 0, full: false, joined: false, resyncDue: false, checkDue: false, retry: null, retryFull: false, bound: [],
  baseline: {}, dirty: {}, problem: null, blocked: null, skipped: 0, unreadable: [], held: 0,
});

export const keyV2 = (c: string, localId: string) => `${c}:${localId}`;
export const splitV2 = (key: string): { c: SyncCollection; localId: string } => { const i = key.indexOf(':'); return { c: key.slice(0, i) as SyncCollection, localId: key.slice(i + 1) }; };

const isSingleton = (c: string) => (SINGLETON_COLLECTIONS as readonly string[]).includes(c);

/**
 * Which of the missing records must not be believed as deleted. A store that failed to load looks exactly like a rider who deleted
 * everything, so: a one-record collection never; most of a collection, or of everything, never; two or more that leave a store empty never.
 */
export function heldKeys(missing: string[], baselineKeys: string[], emptyStores: ReadonlySet<string>): Set<string> {
  const tally = (keys: string[]) => { const n = new Map<string, number>(); for (const k of keys) { const c = splitV2(k).c; n.set(c, (n.get(c) ?? 0) + 1); } return n; };
  const gone = tally(missing), total = tally(baselineKeys);
  const mass = (g: number, t: number) => g >= MASS_DELETE_MIN && g * 2 > t;
  const all = mass(missing.length, baselineKeys.length);
  return new Set(missing.filter((k) => {
    const c = splitV2(k).c, g = gone.get(c)!;
    return all || isSingleton(c) || mass(g, total.get(c) ?? 0) || (emptyStores.has(c) && g >= 2);
  }));
}

/** The deletes to note for records carried over from plaintext sync (`legacy`) that the rider has since removed by hand. */
export function carriedRemovals(baseline: V2State['baseline'], dirty: V2State['dirty'], missing: string[], removedAt: (key: string) => number | undefined): V2State['dirty'] {
  return Object.fromEntries(missing.flatMap((k) => {
    if (baseline[k]?.legacy === undefined || dirty[k]?.deleted) return [];
    const at = removedAt(k);
    return at === undefined ? [] : [[k, { updatedAt: at, deleted: true, meant: true as const }]];
  }));
}

/** Finds new, edited and deleted items by comparing the bound stores with the baseline. Collections with no ready binding are left alone. */
export function scanV2(state: V2State, bindings: Binding[], now: number): V2State {
  const ready = bindings.filter((b) => b.ready());
  const bound = new Set<string>(ready.map((b) => b.collection));
  const baseline = { ...state.baseline };
  const dirty = { ...state.dirty };
  const seen = new Set<string>();
  const empty = new Set<string>();
  for (const b of ready) {
    const items = b.list();
    if (items.length === 0) empty.add(b.collection);
    for (const item of items) {
      const key = keyV2(b.collection, item.id);
      seen.add(key);
      if (b.removedAt?.(item.id) !== undefined) b.forgetRemoved?.(item.id);
      if (Object.keys(item.data).length === 0) { delete dirty[key]; continue; } // an empty record is never sent: it could overwrite a real one
      const base = baseline[key];
      const hash = hashOf(item.data);
      if (base && base.hash === hash) { delete dirty[key]; continue; }
      const prior = dirty[key];
      if (prior && !prior.deleted && prior.hash === hash) continue;
      // A ride new to the cloud is sent as of now: one brought back by an import must not look older than what happened to it since.
      const updatedAt = !base && b.collection === 'ride' ? now : (item.updatedAt ?? now);
      dirty[key] = { updatedAt, deleted: false, hash };
    }
  }

  const known = Object.keys(baseline).filter((k) => bound.has(splitV2(k).c));
  const missing = known.filter((k) => !seen.has(k));
  const removedAt = (k: string) => { const { c, localId } = splitV2(k); return ready.find((b) => b.collection === c)!.removedAt?.(localId); };
  // Even before the first full pull: a carried-over record removed by hand would otherwise be taken back from the cloud.
  Object.assign(dirty, carriedRemovals(baseline, dirty, missing, removedAt));
  // Never sent, or kept after a resync: forgetting one tells the server nothing. A removal carried over from plaintext sync is not that:
  // the cloud copy may hold the record under a seq this phone has not seen.
  const quiet = (k: string) => (baseline[k]!.seq === 0 && !baseline[k]!.sent && !(dirty[k]?.meant && baseline[k]!.legacy !== undefined)) || baseline[k]!.gone === true;
  let held = 0;
  let resyncDue = state.resyncDue;
  // Before the first full pull nothing has been agreed, so nothing missing is a delete.
  if (state.joined) {
    const real = missing.filter((k) => !quiet(k));
    const refused = heldKeys(real, known.filter((k) => !quiet(k)), empty);
    for (const key of missing) {
      if (quiet(key)) { delete baseline[key]; delete dirty[key]; continue; }
      const at = removedAt(key);
      const meant = at !== undefined || (!!dirty[key]?.deleted && !!dirty[key]!.meant);
      if (refused.has(key) && !meant) {
        // Not believed: forget it, so the full pull brings it back instead of skipping it as "already here".
        held += 1; delete baseline[key]; delete dirty[key]; resyncDue = true;
        continue;
      }
      dirty[key] = { updatedAt: dirty[key]?.deleted ? dirty[key]!.updatedAt : (at ?? now), deleted: true, ...(meant ? { meant: true as const } : {}) };
    }
  }
  // Created and deleted before it ever reached the server: nothing to tell it.
  for (const key of Object.keys(dirty)) if (bound.has(splitV2(key).c) && !seen.has(key) && !baseline[key]) delete dirty[key];
  return { ...state, baseline, dirty, held, resyncDue };
}

/**
 * Plaintext sync's baseline, carried into encrypted sync: what was clean then takes the cloud's copy, what was not is merged. The
 * hashes carry over because a binding lists the same data the old adapter did. Deletes still waiting carry over too: dropped, the
 * cloud's copy would put the record back.
 */
export function convertLegacy(legacy: Pick<SyncState, 'baseline' | 'dirty'>, userId: string, keyId: string, opaque: (c: string, localId: string) => string): V2State {
  const state = initialV2(userId, keyId);
  for (const [key, b] of Object.entries(legacy.baseline)) {
    const { c, localId } = splitV2(key);
    if (c !== 'ride' && c !== 'trip' && c !== 'todo') continue; // moments never had a phone store
    state.baseline[key] = { hash: b.hash, seq: 0, opaqueId: opaque(c, localId), v: 1, legacy: b.serverUpdatedAt };
    const waiting = legacy.dirty[key];
    if (waiting?.deleted) state.dirty[key] = { updatedAt: waiting.updatedAt, deleted: true, meant: true };
  }
  return state;
}
