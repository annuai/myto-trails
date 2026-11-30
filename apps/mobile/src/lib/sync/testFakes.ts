// Test doubles for the encrypted engine and the migration: phones with in-memory stores, the memory server as an API, and a plaintext
// (v1) server that can be frozen and retired. Only tests import this.

import { attachTripLines, decideSync, detachTripLines, forkId, TRIP_LINES_FIELD, type SyncCollection, type TripLines } from '@moto-trails/domain';
import { createMemorySyncServer } from '@moto-trails/domain/sync-memory-server';
import type { LatLng } from '@/lib/geo';
import { deriveSyncKeys, openRecord, type SyncKeys, type UnlockedKey } from '@/lib/syncCrypto';
import { isApplying } from './applying';
import { bindList, type Binding, type BoundStore, type FileCodec } from './binding';
import { joinV2, runMigration, type MigrationApi, type SyncStoreState } from './migrateLegacy';
import { runSync, type SyncApi } from './runSync';
import { SyncKeyRejected, runSyncV2 } from './runSyncV2';
import { initialState, scan, type Adapter, type Pulled, type PushResult } from './syncCore';
import { initialV2, scanV2, type V2State } from './syncCoreV2';
import { decodeTrack, encodeTrack } from './trackCodec';

export type Row = { id: string; updatedAt?: number; data: Record<string, unknown>; points?: LatLng[] };
export const points = (n: number, from = 0): LatLng[] => Array.from({ length: n }, (_, i) => ({ lat: 12.9 + (from + i) * 1e-4, lng: 77.5 + i * 1e-4, t: 1_700_000_000_000 + i * 1000 }));

type Rows = { rows: Row[] };
function fakeStore() {
  let state: Rows = { rows: [] };
  let writes = 0;
  const store: BoundStore<Rows> & { hydrated: boolean; writes: () => number } = {
    hydrated: true, writes: () => writes,
    getState: () => state,
    setState: (patch) => { writes += 1; state = { ...state, ...patch }; },
    persist: { hasHydrated: () => store.hydrated },
  };
  return store;
}

export const KINDS = ['ride', 'todo', 'trip', 'contact', 'medical', 'settings'] as const;
export type Kind = (typeof KINDS)[number];

export type Phone = ReturnType<typeof createPhone>;

/** A phone: one store per kind, bound for encrypted sync and adapted for plaintext sync, with a persisted sync state. */
export function createPhone(deviceId: string, clock: { t: number }) {
  const stores = Object.fromEntries(KINDS.map((k) => [k, fakeStore()])) as Record<Kind, ReturnType<typeof fakeStore>>;
  const rowsOf = (k: Kind) => stores[k].getState().rows;
  const find = (k: Kind, id: string) => rowsOf(k).find((r) => r.id === id);
  const write = (k: Kind, rows: Row[]) => stores[k].setState({ rows });

  /** As store/syncLocal keeps them: what the rider removed by hand. */
  const removed = new Map<string, number>();
  const removalsOf = (kind: Kind) => ({ removedAt: (id: string) => removed.get(`${kind}:${id}`), forgetRemoved: (id: string) => { removed.delete(`${kind}:${id}`); } });

  const rideFile: FileCodec = {
    class: 'track', field: 'trackBlob', keepWhenMissing: true,
    pack: (item) => { const p = find('ride', item.id)?.points; return { data: item.data, bytes: p?.length ? encodeTrack(p) : null }; },
    unpack: (data, bytes) => (bytes ? { data, extra: decodeTrack(bytes) } : { data }),
  };
  const tripFile: FileCodec = {
    class: 'track', field: TRIP_LINES_FIELD,
    pack: (item) => { const s = detachTripLines(item.data); return { data: s.data, bytes: s.lines ? new TextEncoder().encode(JSON.stringify(s.lines)) : null }; },
    unpack: (data, bytes) => ({ data: attachTripLines(data, bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as TripLines) : null) }),
  };

  const binding = (kind: Kind) => bindList<Rows, Row>({
    collection: kind as SyncCollection, store: stores[kind], removals: removalsOf(kind), rows: (s) => s.rows, write: (rows) => ({ rows }), idOf: (r) => r.id,
    toItem: (r) => ({ id: r.id, updatedAt: kind === 'trip' ? undefined : r.updatedAt, data: r.data }),
    toRow: (id, data, updatedAt, current, extra) => ({ id, data, updatedAt, points: (extra as { points?: LatLng[] } | undefined)?.points ?? current?.points }),
    file: kind === 'ride' ? rideFile : kind === 'trip' ? tripFile : undefined,
  });
  const bindings: Binding[] = KINDS.map(binding);

  const adapters: Adapter[] = (['ride', 'trip', 'todo'] as const).map((kind): Adapter => {
    const b = bindings.find((x) => x.collection === kind)!;
    return {
      kind, list: b.list, get: b.get, ...removalsOf(kind),
      put: (id, data, updatedAt, extra) => b.apply([{ type: 'put', id, data, updatedAt, extra }]),
      remove: (id) => b.apply([{ type: 'remove', id }]),
      ...(kind === 'ride' ? {
        rekey: (from: string, to: string, suffix: string) => write('ride', rowsOf('ride').map((r) => (r.id === from ? { ...r, id: to, data: { ...r.data, name: `${String(r.data.name)}${suffix}` }, updatedAt: ++clock.t } : r))),
        track: (id: string) => { const p = find('ride', id)?.points; return p?.length ? encodeTrack(p) : null; },
      } : {}),
    };
  });

  let state: SyncStoreState = { ...initialState(deviceId), v2: null, migration: null };
  const phone = {
    deviceId, stores, bindings, adapters,
    key: null as UnlockedKey | null,
    get state() { return state; },
    set(patch: Partial<SyncStoreState>) { state = { ...state, ...patch }; },
    rows: rowsOf,
    row: find,
    edit(kind: Kind, id: string, data: Record<string, unknown>, pts?: LatLng[]) {
      clock.t += 1000;
      const old = find(kind, id);
      const next: Row = { id, data, updatedAt: clock.t, points: pts ?? old?.points };
      write(kind, old ? rowsOf(kind).map((r) => (r.id === id ? next : r)) : [...rowsOf(kind), next]);
      phone.scan();
    },
    /** The rider removes an item, as a store's remove action does it. */
    remove(kind: Kind, id: string) { clock.t += 1000; removed.set(`${kind}:${id}`, clock.t); write(kind, rowsOf(kind).filter((r) => r.id !== id)); phone.scan(); },
    /** What the edit watcher does after a change. */
    scan() {
      if (isApplying()) return;
      if (state.v2) phone.set({ v2: scanV2(state.v2, bindings, clock.t) });
      else if (!state.migration && state.enabled) phone.set(scan(state, adapters, clock.t));
    },
    /** Turns encrypted sync on with an existing cloud key, as `startSyncV2` does. */
    unlock(key: UnlockedKey) { phone.key = key; phone.set(joinV2(state, deriveSyncKeys(key))); },
    async sync(api: MigrationApi) {
      const keys = deriveSyncKeys(phone.key!);
      return runSyncV2({ api, bindings, keys, deviceId, now: () => clock.t, get: () => state.v2!, set: (v2: V2State) => phone.set({ v2 }) });
    },
    async migrate(api: MigrationApi, legacy: SyncApi) {
      return runMigration({ store: { get: () => state, set: phone.set }, legacy: { api: legacy, adapters }, api, bindings, keys: deriveSyncKeys(phone.key!), now: () => clock.t });
    },
    async legacySync(api: SyncApi) {
      return runSync({ api, adapters, get: () => state, set: (s) => phone.set(s), now: () => clock.t });
    },
    reset() { state = { ...state, v2: initialV2(phone.key!.userId, phone.key!.keyId) }; },
  };
  return phone;
}

export const testKey = (n: number): UnlockedKey => ({ userId: 'rider-1', keyId: n.toString(16).padStart(32, '0'), key: new Uint8Array(32).fill(n) });

export type Cloud = ReturnType<typeof createCloud>;

/** The memory server, its clock, the plaintext server beside it, and both as the engine's APIs. */
export function createCloud(clock: { t: number }, opts: { manifestPage?: number; pullLimit?: number } = {}) {
  let serverNow = 0;
  const server = createMemorySyncServer({ now: () => serverNow });
  const legacy = createLegacyServer();
  let retiredAt: number | null = null;
  const quota = { prepare: false };
  const api: MigrationApi = {
    async sync(req) {
      const r = server.sync({ ...req, limit: Math.min(opts.pullLimit ?? req.limit, req.limit), push: req.push.map((c) => (c.deleted ? { c: c.c, id: c.id, v: c.v, baseSeq: c.baseSeq, deleted: true, blobs: c.blobs } : c)) });
      if (!r.ok) { if (r.error === 'invalid_request') throw new Error(r.message); throw new SyncKeyRejected(r.error); }
      return r.response;
    },
    async manifest(after) { return server.manifest(after, opts.manifestPage); },
    async prepare(items) {
      if (quota.prepare) return { items: items.map((i) => ({ id: i.id, status: 'over_quota' as const })) };
      const r = server.prepareBlobs({ items });
      if (!r.ok) throw new Error('bad prepare');
      return { items: r.items };
    },
    async upload(url, bytes) { const r = server.uploadBlob(url.slice('memory:'.length), bytes); if (r !== 'ok') throw new Error(r); },
    async commit(id) { if (server.commitBlob(id) !== 'ok') throw new Error('commit'); },
    async getBlob(id) { return server.getBlob(id); },
    async getKeyring() { return server.getKeyring(); },
    async putKeyring(body) {
      const r = server.putKeyring({ keyring: body.keyring, ifVersion: body.ifVersion });
      if (r.ok) { legacy.freeze(); return 'ok'; }
      if (r.error === 'invalid_request') throw new Error(r.error);
      return r.error;
    },
    async retireLegacy() {
      // As the real server checks it: a record deleted since still counts, and ride routes are counted too.
      // A tombstone counts too, whether or not the record was ever stored.
      const held = server.items();
      for (const [kind, n] of Object.entries(legacy.liveCounts())) if (held.filter((r) => r.c === kind).length < n) return 'incomplete';
      if (held.filter((r) => r.c === 'ride' && (r.deleted || r.blobs.some((b) => server.getBlob(b)))).length < legacy.trackCount()) return 'incomplete';
      retiredAt ??= serverNow;
      legacy.retire();
      return 'ok';
    },
  };
  return {
    server, legacy, api, quota,
    retired: () => retiredAt !== null,
    legacyApi: (deviceId: string) => legacy.api(deviceId),
    /** Creates the cloud copy for a key, as another phone would have. */
    keyring(key: UnlockedKey) { const r = server.putKeyring({ keyring: { keyId: key.keyId }, ifVersion: 0 }); if (!r.ok) throw new Error(r.error); },
    purgeAfter(days: number) { serverNow += days * 86_400_000; server.purge(); clock.t += 1; },
    /** Every live record on the server, opened. */
    live(keys: SyncKeys) {
      return server.items().filter((r) => !r.deleted).map((r) => ({ c: r.c, ...openRecord(keys, { c: r.c, id: r.id, v: r.v, enc: r.enc! }) }));
    },
  };
}

/** Plaintext sync's server, with the real conflict rule, and the freeze that starts once a rider has a keyring. */
export function createLegacyServer() {
  type Kinds = 'ride' | 'trip' | 'todo';
  type Rec = { kind: Kinds; id: string; data: Record<string, unknown>; updatedAt: number; origin: string; deleted: boolean; track?: Uint8Array; seq: number };
  const recs = new Map<string, Rec>();
  let seq = 0, frozen = false, retired = false;
  const refuse = () => { if (frozen) throw new Error('upgrade_required'); };
  const api = (deviceId: string): SyncApi => ({
    async push(_d, changes) {
      refuse();
      const out: PushResult = { accepted: [], conflicts: [], stale: [], overQuota: [] };
      for (const c of changes as { kind: Kinds; id: string; data?: Record<string, unknown>; updatedAt: string; baseUpdatedAt: string | null; deleted?: boolean }[]) {
        const k = `${c.kind}:${c.id}`; const row = recs.get(k);
        const dec = decideSync(c.kind, row ? { updatedAt: row.updatedAt, originDevice: row.origin, deleted: row.deleted } : null, { updatedAt: Date.parse(c.updatedAt), deviceId, baseUpdatedAt: c.baseUpdatedAt ? Date.parse(c.baseUpdatedAt) : null, deleted: c.deleted === true });
        if (dec === 'stale') { out.stale.push({ kind: c.kind, id: c.id }); continue; }
        if (dec === 'fork') {
          const copyId = forkId(c.id, deviceId);
          recs.set(`ride:${copyId}`, { kind: 'ride', id: copyId, data: { ...c.data, name: `${String(c.data!.name)} (other phone)` }, updatedAt: Date.parse(c.updatedAt), origin: deviceId, deleted: false, seq: ++seq });
          out.conflicts.push({ kind: c.kind, id: c.id, copyId }); continue;
        }
        recs.set(k, { kind: c.kind, id: c.id, data: c.data ?? {}, updatedAt: Date.parse(c.updatedAt), origin: deviceId, deleted: c.deleted === true, track: c.deleted ? undefined : row?.track, seq: ++seq });
        out.accepted.push({ kind: c.kind, id: c.id });
      }
      return out;
    },
    async pull({ since, deviceId: asker, limit, frozen: frozenRead }) {
      // A frozen rider gets an empty page and the same cursor, never a delete; only the phone doing the move still reads.
      if (retired || (frozen && !frozenRead)) return { changes: [], cursor: since ?? '0', more: false };
      const from = since === null ? 0 : Number(since);
      const rows = [...recs.values()].filter((r) => r.seq > from && r.origin !== asker).sort((a, b) => a.seq - b.seq);
      const page = rows.slice(0, limit);
      return { changes: page.map((r): Pulled => ({ kind: r.kind, id: r.id, data: r.deleted ? {} : r.data, updatedAt: new Date(r.updatedAt).toISOString(), deleted: r.deleted, hasTrack: r.track !== undefined })), cursor: String(page.at(-1)?.seq ?? from), more: rows.length > page.length };
    },
    async putTrack(id, bytes) { refuse(); const r = recs.get(`ride:${id}`); if (!r || r.deleted) return 'no_such_ride'; r.track = bytes; r.seq = ++seq; return 'ok'; },
    async getTrack(id) { return retired ? null : (recs.get(`ride:${id}`)?.track ?? null); },
  });
  return {
    api, recs,
    freeze: () => { frozen = true; },
    frozen: () => frozen,
    retire: () => { retired = true; recs.clear(); },
    trackCount: () => [...recs.values()].filter((r) => !r.deleted && r.track).length,
    liveCounts: () => { const n: Record<string, number> = {}; for (const r of recs.values()) if (!r.deleted) n[r.kind] = (n[r.kind] ?? 0) + 1; return n; },
  };
}
