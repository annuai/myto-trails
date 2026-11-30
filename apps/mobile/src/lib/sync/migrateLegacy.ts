/**
 * Moving a rider from plaintext sync (v1) to encrypted sync (docs/sync-design.md). Saved after each step and safe to repeat. Nothing
 * local is removed by it: until the cloud copy has everything, the plaintext copy stays on the server.
 */
import { forkId, specOf, type SyncV2KeyringPut, type SyncV2KeyringRecord, type SyncV2Manifest } from '@moto-trails/domain';
import { opaqueId, type SyncKeys } from '@/lib/syncCrypto';
import { whileApplying } from './applying';
import type { Binding } from './binding';
import { runSync, type SyncApi } from './runSync';
import { runSyncV2, type SyncV2Api } from './runSyncV2';
import { hashOf, type Adapter, type Pulled, type SyncState } from './syncCore';
import { decodeTrack } from './trackCodec';
import { convertLegacy, initialV2, keyV2, splitV2, type V2State } from './syncCoreV2';

/** The phone that made the cloud key, on its way over. Phones that only unlock it have none. */
export type Migration = {
  /** `upload`: the keyring is not on the server yet. `push`: sending everything. `retire`: asking the server to drop the plaintext. */
  step: 'upload' | 'push' | 'retire';
  userId: string;
  keyId: string;
  /** Wrapped, so safe to keep until it is uploaded. */
  keyring: Record<string, unknown>;
  /** Plaintext sync was on when this began. Otherwise the last pull only happens if the server holds something. Nothing is ever sent in plaintext. */
  legacy: boolean;
  /** The records the plaintext server held: each must be in the cloud copy before the plaintext may go. */
  keys: string[];
  /** Those among them whose ride route it held: the cloud copy's record must name a file. */
  tracks: string[];
  /** Records (`collection:opaqueId`) deleted in the cloud copy since: gone on purpose, not missing. */
  gone: string[];
  /** Failed tries per record to read its ride route from the old copy. */
  tries?: Record<string, number>;
  /** Records whose route could not be read after `MAX_ROUTE_TRIES`: moved without it, and the old copy is kept for them. */
  lost?: string[];
  /** Why the plaintext copy is still there, in words for the rider. */
  note?: string;
};

/** What the rider is told while the new copy lacks something the old one holds. */
export const missingNote = (n: number) =>
  `${n ? `${n} item${n === 1 ? '' : 's'}` : 'Some items'} from your old cloud copy ${n === 1 ? 'is' : 'are'} not in the new one yet. The old copy is kept. Open sync on your other phones to send them.`;

/** The persisted sync store: plaintext sync's own fields, and encrypted sync's once the rider has a key. */
export type SyncStoreState = SyncState & { v2: V2State | null; migration: Migration | null };

export type MigrationApi = SyncV2Api & {
  getKeyring(): Promise<SyncV2KeyringRecord | null>;
  putKeyring(body: SyncV2KeyringPut): Promise<'ok' | 'version_conflict' | 'key_changed'>;
  /** `incomplete`: the server counts less in the encrypted copy than in the plaintext one, and keeps both. */
  retireLegacy(): Promise<'ok' | 'incomplete'>;
};

export type MigrationDeps = {
  /** `set` merges. Both may throw to stop a run whose state was reset under it. */
  store: { get: () => SyncStoreState; set: (patch: Partial<SyncStoreState>) => void };
  legacy: { api: SyncApi; adapters: Adapter[] };
  api: MigrationApi;
  bindings: Binding[];
  keys: SyncKeys;
  now: () => number;
};

export class MigrationStopped extends Error {
  constructor(readonly reason: 'legacy_incomplete' | 'other_keyring') {
    super(reason === 'legacy_incomplete'
      ? 'Your cloud copy has not all come to this phone yet. Sync will try again.'
      : 'Sync was already set up on another phone. Unlock it with that passphrase or recovery code.');
    this.name = 'MigrationStopped';
  }
}

/** What the rider is told while a ride's route in the old copy is missing or damaged. */
export const lostNote = (n: number) => `${n} ride route${n === 1 ? '' : 's'} in your old cloud copy could not be read. Everything else syncs, and the old copy is kept.`;

/** How many failed reads of one route before the move goes on without it: a route that is gone would otherwise stop sync for good. */
export const MAX_ROUTE_TRIES = 3;
const LEGACY_KINDS = ['ride', 'trip', 'todo'];
const FROZEN_MAX_PAGES = 200;
/** Asked for under another name: the server leaves out a phone's own changes, and this pull wants everything. */
const EVERYTHING = '.all';

/** The persisted store of an older version, brought up: everything plaintext sync knew is kept. */
export const upgradeSyncStore = (persisted: unknown): SyncStoreState => {
  const s = persisted as Partial<SyncStoreState>;
  return { ...s, v2: s.v2 ?? null, migration: s.migration ?? null } as SyncStoreState;
};

/** Plaintext sync's bookkeeping, emptied once it has been carried over: it must never be used again. */
const legacyCleared = { cursor: null, baseline: {}, dirty: {}, tracksPending: [], fullPull: false, blocked: null, skipped: 0, held: 0 } satisfies Partial<SyncState>;

/** The state to store when this phone made a new cloud key. Call after the key is saved on the phone. */
export const beginMigration = (s: SyncStoreState, key: { userId: string; keyId: string }, keyring: Record<string, unknown>): Partial<SyncStoreState> => ({
  enabled: true, lastError: null,
  migration: { step: 'upload', userId: key.userId, keyId: key.keyId, keyring, legacy: s.migration?.legacy ?? (s.enabled && !s.v2), keys: s.migration?.keys ?? [], tracks: s.migration?.tracks ?? [], gone: [], lost: s.migration?.lost ?? [] },
});

/** The state to store when this phone unlocked a cloud key that is already on the server. */
export const joinV2 = (s: SyncStoreState, keys: SyncKeys): Partial<SyncStoreState> => ({
  enabled: true, lastError: null, migration: null, ...legacyCleared,
  // Only the first time away from plaintext sync is there anything to carry over.
  v2: s.v2 ? initialV2(keys.userId, keys.keyId) : convertLegacy(s, keys.userId, keys.keyId, (c, id) => opaqueId(keys, c, id)),
});

/** One run of whatever is left to do. `waiting`: call again later. Throws `MigrationStopped`, or the network's errors. */
export async function runMigration(d: MigrationDeps): Promise<'done' | 'waiting'> {
  let m = d.store.get().migration;
  if (!m) return 'done';
  if (m.keyId !== d.keys.keyId || m.userId !== d.keys.userId) return 'waiting';
  // The server stops taking plaintext once it has the keyring, so everything plaintext sync held must be sendable first.
  const ready = new Set(d.bindings.filter((b) => b.ready()).map((b) => b.collection as string));
  if (!d.bindings.every((b) => b.ready()) || !LEGACY_KINDS.every((k) => ready.has(k))) return 'waiting';

  if (m.step === 'upload') {
    await uploadKeyring(d, m);
    // Before the legacy state is carried over: the retire below must not drop anything this phone has not seen.
    if (!d.store.get().v2) await frozenRead(d);
    const s = d.store.get();
    const v2 = s.v2 ? initialV2(m.userId, m.keyId) : convertLegacy(s, m.userId, m.keyId, (c, id) => opaqueId(d.keys, c, id));
    d.store.set({ v2, migration: { ...s.migration!, step: 'push' }, ...legacyCleared });
  }

  const update = (patch: Partial<Migration>) => d.store.set({ migration: { ...d.store.get().migration!, ...patch } });
  queueDropped(d);
  const { complete, notice } = await runSyncV2({
    api: noteDeletes(d, update), bindings: d.bindings, keys: d.keys, deviceId: d.store.get().deviceId, now: d.now,
    get: () => d.store.get().v2!, set: (v2) => d.store.set({ v2 }),
  });
  m = d.store.get().migration!;
  let v2 = d.store.get().v2!;
  const unsent = m.keys.filter((k) => v2.dirty[k]).length;
  if (!complete || !v2.joined || unsent) {
    update({ step: 'push', note: notice ?? (complete && unsent ? missingNote(unsent) : undefined) });
    return 'waiting';
  }
  // Removed while the round ran: it goes up before anything is asked of the old copy.
  if (queueDropped(d)) { update({ step: 'push', note: undefined }); return 'waiting'; }
  await recoverRoutes(d, update);
  m = d.store.get().migration!;
  v2 = d.store.get().v2!;
  // The server only compares counts, so this phone checks every record by name before asking.
  const missing = await notHeld(d, m);
  if (missing.length) {
    const state = d.store.get().v2!;
    const baseline = { ...state.baseline };
    // Forgotten, so the next scan sends what this phone has: the whole record, or the route the cloud's copy lacks.
    for (const x of missing) {
      const b = d.bindings.find((y) => y.collection === x.c);
      const item = b?.get(x.localId);
      if (item && (!x.live || b?.file?.pack(item).bytes)) delete baseline[x.key];
    }
    d.store.set({ v2: { ...state, baseline } });
    update({ step: 'push', note: missingNote(missing.length) });
    return 'waiting';
  }
  // Never asked for while a route is only in the old copy.
  if (m.lost?.length) { update({ step: 'retire', note: lostNote(m.lost.length) }); return 'waiting'; }
  update({ step: 'retire', note: undefined });
  if ((await d.api.retireLegacy()) !== 'ok') { update({ note: missingNote(0) }); return 'waiting'; }
  d.store.set({ migration: null });
  return 'done';
}

/** The API, keeping note of every record deleted in the cloud copy while the move is under way. */
function noteDeletes(d: MigrationDeps, update: (patch: Partial<Migration>) => void): SyncV2Api {
  return {
    ...d.api,
    async sync(q) {
      const res = await d.api.sync(q);
      const deleted = [
        ...q.push.filter((c, i) => c.deleted && res.results[i]?.status === 'accepted'),
        ...res.results.flatMap((x) => (x.status === 'conflict' && x.current.deleted ? [x.current] : [])),
        ...res.changes.filter((c) => c.deleted),
      ].map((c) => `${c.c}:${c.id}`);
      if (deleted.length) update({ gone: [...new Set([...d.store.get().migration!.gone, ...deleted])] });
      return res;
    },
  };
}

/**
 * A record the old copy holds that the rider removed before the new copy ever had it leaves nothing to send, so the old copy would be
 * kept for ever. Its delete is queued as one carried over from plaintext sync (sent with no `baseSeq`). Only for a removal made by
 * hand: a list that failed to load looks the same, and deleting for that would lose the records when the old copy goes. True when it
 * queued any.
 */
function queueDropped(d: MigrationDeps): boolean {
  const m = d.store.get().migration!, v2 = d.store.get().v2!;
  const gone = new Set(m.gone);
  const baseline = { ...v2.baseline }, dirty = { ...v2.dirty };
  let queued = false;
  for (const key of m.keys) {
    const { c, localId } = splitV2(key);
    const b = d.bindings.find((x) => x.collection === c);
    const at = b?.removedAt?.(localId);
    if (!b || at === undefined || baseline[key] || b.get(localId)) continue;
    const id = opaqueId(d.keys, c, localId);
    if (gone.has(`${c}:${id}`)) continue;
    baseline[key] = { hash: '', seq: 0, opaqueId: id, v: specOf(c).v, legacy: at, sent: true };
    dirty[key] = { updatedAt: at, deleted: true, meant: true };
    queued = true;
  }
  if (queued) d.store.set({ v2: { ...v2, baseline, dirty } });
  return queued;
}

/**
 * Fetches from the old copy the routes this phone's rides lack (one removed here and then brought back by a later edit elsewhere has
 * only the old copy to get it from), tries those given up on once more, and lets go of those that no longer matter.
 */
async function recoverRoutes(d: MigrationDeps, update: (patch: Partial<Migration>) => void): Promise<void> {
  const rides = d.legacy.adapters.find((a) => a.kind === 'ride');
  const start = d.store.get();
  const lacking = start.migration!.tracks.filter((key) => {
    const id = splitV2(key).localId;
    return !start.v2!.baseline[key]?.blob && !!rides?.get(id) && !rides.track?.(id);
  });
  for (const key of new Set([...(start.migration!.lost ?? []), ...lacking])) {
    const { c, localId } = splitV2(key);
    if (rides?.get(localId) && !rides.track?.(localId)) {
      const route = readRoute(await d.legacy.api.getTrack(localId).catch(() => null));
      const now = rides.get(localId);
      if (route && now) whileApplying(() => rides.put(localId, now.data, now.updatedAt ?? d.now(), route));
      else if (!route) routeGivenUp(d, key);
    }
    const m = d.store.get().migration!;
    const rest = m.lost!.filter((x) => x !== key);
    // Held here again: from now on the cloud copy must have it, like any other route.
    if (rides?.track?.(localId)) update({ lost: rest, tracks: [...new Set([...m.tracks, key])] });
    else if (!rides?.get(localId) && (rides?.removedAt?.(localId) !== undefined || m.gone.includes(`${c}:${opaqueId(d.keys, c, localId)}`))) update({ lost: rest });
  }
}

const readRoute = (bytes: Uint8Array | null): ReturnType<typeof decodeTrack> | undefined => {
  if (!bytes) return undefined;
  try { return decodeTrack(bytes); } catch { return undefined; }
};

/** Counts a failed read of a route. True once enough have failed (or it was given up before): the move then goes on without it. */
function routeGivenUp(d: MigrationDeps, key: string): boolean {
  const m = d.store.get().migration!;
  if (m.lost?.includes(key)) return true;
  const n = (m.tries?.[key] ?? 0) + 1;
  const done = n >= MAX_ROUTE_TRIES;
  d.store.set({ migration: { ...m, tries: { ...m.tries, [key]: n }, ...(done ? { lost: [...(m.lost ?? []), key], tracks: m.tracks.filter((x) => x !== key) } : {}) } });
  return done;
}

/** The plaintext records the cloud copy does not hold: neither listed live (with its route, for a ride that had one) nor deleted since. */
async function notHeld(d: MigrationDeps, m: Migration) {
  if (!m.keys.length) return [];
  const live = new Set<string>();
  for (let after: number | null = 0; after !== null; ) {
    const page: SyncV2Manifest = await d.api.manifest(after);
    for (const i of page.items) live.add(`${i.c}:${i.id}`);
    after = page.next;
  }
  const gone = new Set(m.gone), tracks = new Set(m.tracks);
  const baseline = d.store.get().v2!.baseline;
  return m.keys.flatMap((key) => {
    const { c, localId } = splitV2(key);
    // A kind with no collection here (a moment) cannot be checked, so it is never called held.
    const ref = `${c}:${opaqueId(d.keys, c, localId)}`;
    const there = live.has(ref);
    if (gone.has(ref) || (there && !(tracks.has(key) && !baseline[key]?.blob))) return [];
    return [{ key, c, localId, live: there }];
  });
}

async function uploadKeyring(d: MigrationDeps, m: Migration): Promise<void> {
  const stop = (): never => {
    d.store.set({ migration: null });
    throw new MigrationStopped('other_keyring');
  };
  const there = await d.api.getKeyring();
  if (there) { if (there.keyId !== m.keyId) stop(); return; } // ours: an earlier run's answer was lost
  // Right before the upload, every time: from the upload on the server takes no more plaintext from any phone. What another phone writes
  // in between is read afterwards (`frozenRead`).
  if (!d.store.get().v2) await legacyPull(d, m);
  if ((await d.api.putKeyring({ keyring: m.keyring, keyId: m.keyId, ifVersion: 0 })) === 'ok') return;
  if ((await d.api.getKeyring())?.keyId !== m.keyId) stop();
}

/**
 * Reads the plaintext copy as it stands once the server takes no more of it. What another phone wrote after this phone's last pull is
 * only there, and is deleted a week after the retire, whether or not that phone ever comes back. Nothing is sent, and nothing local is
 * removed: a delete seen only here is not believed, and a record missing here is brought back.
 */
async function frozenRead(d: MigrationDeps): Promise<void> {
  const deviceId = `${d.store.get().deviceId}${EVERYTHING}`;
  const latest = new Map<string, Pulled>();
  let since: string | null = null;
  for (let page = 0, more = true; more; page++) {
    if (page === FROZEN_MAX_PAGES) throw new MigrationStopped('legacy_incomplete');
    const res: Awaited<ReturnType<SyncApi['pull']>> = await d.legacy.api.pull({ deviceId, since, limit: 100, frozen: true });
    for (const c of res.changes) latest.set(keyV2(c.kind, c.id), c);
    since = res.cursor;
    more = res.more;
  }
  let waiting = false;
  for (const c of latest.values()) {
    const a = d.legacy.adapters.find((x) => x.kind === c.kind);
    if (!a || c.deleted || keepDelete(d, a, c)) continue;
    let route: ReturnType<typeof decodeTrack> | undefined;
    if (c.kind === 'ride' && c.hasTrack && !a.track?.(c.id)) {
      route = readRoute(await d.legacy.api.getTrack(c.id));
      // Every unreadable route is counted in one pass, so several do not each take their own run of tries.
      if (!route && !routeGivenUp(d, keyV2(c.kind, c.id))) { waiting = true; continue; }
    }
    takeFrozen(d, a, c, route);
  }
  if (waiting) throw new MigrationStopped('legacy_incomplete');
  const m = d.store.get().migration!;
  const keys = new Set(m.keys), tracks = new Set(m.tracks);
  for (const [key, c] of latest) {
    if (!c.deleted) {
      keys.add(key);
      // As the frozen copy stands: a route it no longer holds (the ride was deleted and written again) must not be waited for.
      if (c.hasTrack && !m.lost?.includes(key)) tracks.add(key); else tracks.delete(key);
      continue;
    }
    // Deleted there, so it holds no route. Not held here either: nothing to wait for. One still held here goes up with the rest.
    tracks.delete(key);
    if (!d.legacy.adapters.find((x) => x.kind === c.kind)?.get(c.id)) keys.delete(key);
  }
  d.store.set({ migration: { ...m, keys: [...keys], tracks: [...tracks] } });
}

/**
 * Whether this phone removed the record and the frozen copy is no newer than that: then the delete stands, and is noted so it carries
 * into encrypted sync. Putting it back would undo a delete made while the old copy took no more writes.
 */
function keepDelete(d: MigrationDeps, a: Adapter, c: Pulled): boolean {
  const s = d.store.get();
  const key = keyV2(c.kind, c.id);
  const base = s.baseline[key];
  if (!base || a.get(c.id)) return false;
  const at = a.removedAt?.(c.id);
  const waiting = s.dirty[key]?.deleted ? s.dirty[key]! : at !== undefined ? { updatedAt: at, deleted: true } : undefined;
  const written = Date.parse(c.updatedAt);
  if (!waiting || (base.serverUpdatedAt !== written && written > waiting.updatedAt)) return false;
  d.store.set({ dirty: { ...s.dirty, [key]: waiting } });
  return true;
}

/** Puts one frozen record on this phone, merging it with a change made here since the two last agreed. Synchronous. */
function takeFrozen(d: MigrationDeps, a: Adapter, c: Pulled, route: ReturnType<typeof decodeTrack> | undefined): void {
  const s = d.store.get();
  const key = keyV2(c.kind, c.id);
  const base = s.baseline[key], local = a.get(c.id), at = Date.parse(c.updatedAt);
  const same = !!local && hashOf(local.data) === hashOf(c.data);
  const serverChanged = base?.serverUpdatedAt !== at;
  const localChanged = !!local && base?.hash !== hashOf(local.data);
  if (local && !serverChanged) {
    // Agreed already; at most the route was missing here.
    if (route) whileApplying(() => a.put(c.id, local.data, local.updatedAt ?? at, route));
    return;
  }
  let extra = route;
  if (local && !same && localChanged) {
    if (c.kind === 'ride') {
      if (!a.rekey) return;
      // Both phones changed a ride: as always, both are kept. The server's stays under the ride's id.
      let copy = forkId(c.id, s.deviceId);
      for (let n = 2; a.get(copy); n++) copy = `${forkId(c.id, s.deviceId).slice(0, 72)}~${n}`;
      const mine = a.track?.(c.id);
      extra ??= mine ? decodeTrack(mine) : undefined;
      whileApplying(() => a.rekey!(c.id, copy, ' (other phone)'));
    } else {
      // The noted time counts only for the content it was noted for: an edit made during the move is newer than that.
      const noted = s.dirty[key]?.hash === hashOf(local.data) ? s.dirty[key]!.updatedAt : undefined;
      if (at <= (noted ?? local.updatedAt ?? d.now())) return; // this phone's edit is the later one
    }
  }
  whileApplying(() => a.put(c.id, c.data, at, extra));
  const stored = a.get(c.id);
  if (!stored) return;
  const { [key]: _sent, ...dirty } = d.store.get().dirty;
  d.store.set({ dirty, baseline: { ...d.store.get().baseline, [key]: { hash: hashOf(stored.data), serverUpdatedAt: at, ...(a.track?.(c.id) ? { track: true as const } : {}) } } });
}

/** Brings what only the server holds onto this phone, with plaintext sync's own engine, sending nothing. */
async function legacyPull(d: MigrationDeps, started: Migration): Promise<void> {
  const s = d.store.get();
  const rides = d.legacy.adapters.find((a) => a.kind === 'ride');
  /** Every live record the server sends, and whether it holds a route for it. */
  const held = new Map<string, boolean>();
  const lost = new Set(started.lost);
  const unread = new Set<string>();
  const api: SyncApi = {
    ...d.legacy.api,
    async pull(q) {
      const res = await d.legacy.api.pull({ ...q, deviceId: `${q.deviceId}${EVERYTHING}` });
      for (const c of res.changes) { if (c.deleted) held.delete(keyV2(c.kind, c.id)); else held.set(keyV2(c.kind, c.id), c.hasTrack); }
      // A route given up on is not asked for, so the ride itself comes over.
      return { ...res, changes: res.changes.map((c) => (lost.has(keyV2(c.kind, c.id)) ? { ...c, hasTrack: false } : c)) };
    },
    async getTrack(id) {
      const bytes = await d.legacy.api.getTrack(id);
      if (readRoute(bytes)) return bytes;
      // Points this phone has itself serve as well.
      const mine = rides?.track?.(id) ?? null;
      if (!mine) unread.add(keyV2('ride', id));
      return mine;
    },
  };
  if (!started.legacy) {
    // Nothing there: the plaintext engine is not touched for a rider who never used it.
    const probe = await api.pull({ deviceId: s.deviceId, since: null, limit: 1 });
    if (!probe.changes.length && !probe.more) return;
  }
  // A ride whose points this phone has lost is fetched again, whatever the baseline says it has.
  const baseline = Object.fromEntries(Object.entries(s.baseline).map(([k, b]) => {
    if (!b.track || rides?.track?.(splitV2(k).localId)) return [k, b];
    const { track: _, ...rest } = b;
    return [k, rest];
  }));
  d.store.set({ enabled: true, fullPull: true, baseline });
  await runSync({ api, adapters: d.legacy.adapters, get: () => d.store.get(), set: (next) => d.store.set(next), now: d.now, pullOnly: true });
  for (const key of unread) routeGivenUp(d, key);
  // Still set: a page is left, or a ride's route has not arrived.
  if (d.store.get().fullPull) throw new MigrationStopped('legacy_incomplete');
  const m = d.store.get().migration!;
  const tracks = new Set([...m.tracks, ...[...held].flatMap(([k, track]) => (track ? [k] : []))]);
  for (const k of m.lost ?? []) tracks.delete(k);
  d.store.set({ migration: { ...m, keys: [...new Set([...m.keys, ...held.keys()])], tracks: [...tracks] } });
}
