/**
 * One round of encrypted sync (docs/sync-design.md). The server cannot read records, so this phone seals them, opens what comes back and
 * settles conflicts. Two rules keep data safe: every decision about a store is made and applied with no `await` in between, and nothing
 * local is removed except for a delete the server sent (or a resync confirmed) of an item this phone has not changed.
 */
import {
  SYNC_V2_LIMITS, isSyncOpaqueId, pushVersion, recordBytes, resolveConflict, specOf, stableStringify,
  type SyncData, type SyncSide, type SyncV2BlobPrepareResponse, type SyncV2Change, type SyncV2Item, type SyncV2Manifest, type SyncV2PushResult, type SyncV2Request, type SyncV2Response,
} from '@moto-trails/domain';
import { SyncCryptoError, blobIdOf, decryptBlob, encryptBlob, encryptedBlobSize, opaqueId, openRecord, sealRecord, type ByteSink, type SyncKeys } from '@/lib/syncCrypto';
import type { ByteReader } from '@/lib/backup/stream';
import { whileApplying } from './applying';
import { MEDIA_BLOB_FIELD, type Binding, type BindingOp } from './binding';
import { hashOf, type Item } from './syncCore';
import { carriedRemovals, heldKeys, initialV2, keyV2, scanV2, splitV2, type Base, type V2State } from './syncCoreV2';

/** What the network side must offer. `api/syncV2.ts` implements it over /api/v1; tests use the memory server. */
export type SyncV2Api = {
  /** Throws `SyncKeyRejected` when the server refuses the key id. */
  sync(request: SyncV2Request): Promise<SyncV2Response>;
  manifest(after: number): Promise<SyncV2Manifest>;
  prepare(items: { id: string; class: 'track' | 'media'; bytes: number }[]): Promise<SyncV2BlobPrepareResponse>;
  upload(url: string, bytes: Uint8Array): Promise<void>;
  commit(id: string): Promise<void>;
  /** Null when there is no such file. */
  getBlob(id: string): Promise<Uint8Array | null>;
};

/** The server's rate limit (429). Nothing of the refused request was applied. */
export class SyncLimited extends Error {
  constructor(message = 'Too many syncs. This phone will try again later.') { super(message); this.name = 'SyncLimited'; }
}

/** The server has another key, or none. */
export class SyncKeyRejected extends Error {
  constructor(readonly code: 'key_changed' | 'no_keyring') {
    super(code === 'key_changed' ? 'Sync was reset. Unlock again.' : 'Your cloud copy was removed. Set up sync again.');
    this.name = 'SyncKeyRejected';
  }
}

/** `get` may throw to stop a round whose state has been reset under it (sign out, erase); it is called before every store write. */
export type V2Deps = { api: SyncV2Api; bindings: Binding[]; keys: SyncKeys; deviceId: string; get: () => V2State; set: (s: V2State) => void; now: () => number };

/** The API accepts 64 KB a request, and one record can be 48 KB of it. */
export const MAX_BATCH_CHARS = 48_000;
/** A pulled page is applied this many records at a time, with the progress saved after each, so an interrupted pull resumes. */
export const APPLY_CHUNK = 25;
/** How often one record is merged and sent again in a round before it waits for the next. */
export const MAX_CONFLICTS = 3;
/**
 * A refusal for room is not asked again for this long: every push counts against the day's writes, so a full collection asked every
 * round would use them all up.
 */
export const QUOTA_RETRY_MS = 3_600_000;
/** The server allows 120 calls an hour; what is left over waits for the next round. */
const MAX_CALLS = 60;
const PARALLEL = 4;
const OTHER_ID_TRIES = 1000;

/** `noPush` and `noFiles`: a rate limit stopped those for this round. `notice` is the server's words about it. */
type Round = { conflicts: Map<string, number>; skip: Set<string>; tooLarge: Set<string>; quota: boolean; noPush?: true; noFiles?: true; notice?: string };
type Sent = { key: string; change: SyncV2Change; hash: string; /** The edit time sealed in it. */ at?: number; blob?: string; file?: { id: string; class: 'track' | 'media'; bytes: Uint8Array }; /** The baseline before it was sent. */ prior?: Base };

/**
 * Sends this phone's changes and takes the other phones'. Does nothing unless every binding is ready. Safe to repeat: a failure part-way
 * leaves the work for the next round. `complete` is false when pages or changes are still waiting; `notice` says why a rate limit left
 * changes waiting.
 */
export async function runSyncV2(d: V2Deps): Promise<{ complete: boolean; notice?: string }> {
  // A store that has not been read looks empty, and its records would be skipped by the pull for good.
  if (!d.bindings.length || !d.bindings.every((b) => b.ready())) return { complete: false };
  // Another key or another rider: nothing agreed with the old cloud copy holds. Local data stays and is sent again.
  if (d.get().keyId !== d.keys.keyId || d.get().userId !== d.keys.userId) d.set(initialV2(d.keys.userId, d.keys.keyId));
  try {
    return await round(d, { conflicts: new Map(), skip: new Set(), tooLarge: new Set(), quota: false });
  } catch (e) {
    if (e instanceof SyncKeyRejected) d.set({ ...d.get(), problem: e.code });
    throw e;
  }
}

async function round(d: V2Deps, r: Round): Promise<{ complete: boolean; notice?: string }> {
  const bound = d.bindings.map((b) => b.collection).sort();
  const start = d.get();
  // Records of a collection this phone could not hold went past the cursor.
  const added = bound.some((c) => !start.bound.includes(c)) && start.bound.length > 0;
  d.set({ ...start, bound, ...(added ? (start.joined ? { resyncDue: true } : { cursor: 0 }) : {}) });

  const again = d.get();
  if (again.retry !== null) d.set({ ...again, cursor: Math.min(again.cursor, again.retry - 1), full: again.full || again.retryFull, retry: null, retryFull: false });

  // A full pull is never asked to resync, so one carried over from an earlier round may have missed deletes purged since. Saved, so a
  // round cut short before the check still makes it.
  if (d.get().full) d.set({ ...d.get(), checkDue: true });

  let calls = 0;
  // The first pull comes before any push, so an item both sides already have is adopted rather than sent as new.
  while (!d.get().joined) {
    if (calls++ >= MAX_CALLS) return { complete: false };
    const s = d.get();
    const res = await call(d, { since: s.cursor, full: true, push: [] });
    await applyPulled(d, r, res, true);
    if (!res.more) finishJoin(d);
  }

  d.set(scanV2(d.get(), d.bindings, d.now()));
  if (d.get().resyncDue) await resync(d);
  else if (d.get().checkDue) await reconcile(d);

  let complete = false;
  while (calls++ < MAX_CALLS) {
    const batch = await uploadFiles(d, r, await buildBatch(d, r));
    const s = d.get();
    const full = s.full || s.cursor === 0;
    markSent(d, batch);
    let res: SyncV2Response;
    try { res = await call(d, { since: d.get().cursor, full, push: batch.map((x) => x.change) }); } catch (e) {
      if (!(e instanceof SyncLimited)) throw e;
      unmarkSent(d, batch);
      if (!batch.length) throw e;
      // The day's writes can run out while the hour's calls have not: carry on taking the other phones' changes.
      r.noPush = true; r.notice = e.message;
      continue;
    }
    if (res.resync) { unmarkSent(d, batch); await resync(d); continue; }
    await settle(d, r, batch, res.results);
    await applyPulled(d, r, res, full);
    if (!res.more && !sendable(d, r).length) { complete = true; break; }
  }
  const end = d.get();
  const waitingForRoom = Object.values(end.dirty).some((x) => x.retryAt !== undefined && x.retryAt > d.now());
  d.set({ ...end, blocked: r.quota || waitingForRoom ? 'quota' : null, skipped: r.tooLarge.size });
  return { complete: complete && !r.noPush && !r.noFiles && end.retry === null && !end.resyncDue, ...(r.notice ? { notice: r.notice } : {}) };
}

async function call(d: V2Deps, q: { since: number; full: boolean; push: SyncV2Change[]; limit?: number }): Promise<SyncV2Response> {
  // The largest page: calls are what is rationed.
  const res = await d.api.sync({ deviceId: d.deviceId, keyId: d.keys.keyId, limit: SYNC_V2_LIMITS.maxPull, ...q });
  if (d.get().problem) d.set({ ...d.get(), problem: null });
  return res;
}

// ---- Sending

/**
 * Notes in the baseline, before the request, that these records may now be on the server. Without this, a lost answer followed by a delete
 * or an undo here would look like nothing to send, and the pull never returns a phone its own changes: the phones would stay apart.
 */
function markSent(d: V2Deps, batch: Sent[]): void {
  if (!batch.length) return;
  const state = d.get();
  const baseline = { ...state.baseline };
  for (const x of batch) {
    x.prior = baseline[x.key];
    baseline[x.key] = { ...(x.prior ?? { seq: 0, opaqueId: x.change.id, v: x.change.v }), hash: '', sent: true };
  }
  d.set({ ...state, baseline });
}

/** The server answered and did not take these, so the baseline is what it was. */
function unmarkSent(d: V2Deps, batch: Sent[]): void {
  if (!batch.length) return;
  const state = d.get();
  const baseline = { ...state.baseline };
  for (const x of batch) { if (x.prior) baseline[x.key] = x.prior; else delete baseline[x.key]; }
  d.set({ ...state, baseline });
}

const bindingOf = (d: V2Deps, c: string) => d.bindings.find((b) => b.collection === c);

/** The changes that could go up now. */
function sendable(d: V2Deps, r: Round): string[] {
  const s = d.get();
  if (r.noPush) return [];
  const now = d.now();
  return Object.keys(s.dirty).filter((key) => {
    if (r.skip.has(key) || (r.conflicts.get(key) ?? 0) >= MAX_CONFLICTS || (s.dirty[key]!.retryAt ?? 0) > now) return false;
    const { c, localId } = splitV2(key);
    const b = bindingOf(d, c);
    if (!b) return false;
    const item = b.get(localId), base = s.baseline[key];
    // A delete whose item is back, or an edit whose item has gone, is for the next scan to sort out.
    if (s.dirty[key]!.deleted) return !item && !!base;
    // A record written by a newer app is not rewritten by this one.
    return !!item && Object.keys(item.data).length > 0 && !(base && base.v > specOf(c).v);
  });
}

/** Seals changes until one request is full. */
async function buildBatch(d: V2Deps, r: Round): Promise<Sent[]> {
  const batch: Sent[] = [];
  let size = 0;
  for (const key of sendable(d, r)) {
    if (batch.length >= SYNC_V2_LIMITS.maxChanges || batch.filter((x) => x.file).length >= SYNC_V2_LIMITS.maxPrepare) break;
    let sent: Sent | null;
    try { sent = await seal(d, key); } catch (e) {
      if (!(e instanceof SyncCryptoError) || (e.code !== 'too-large' && e.code !== 'bad-input')) throw e;
      sent = null;
      r.skip.add(key); r.tooLarge.add(key); // stays dirty and on the phone
    }
    if (!sent) continue;
    if (sent.file && r.noFiles) { r.skip.add(key); continue; }
    const length = JSON.stringify(sent.change).length;
    if (batch.length && size + length > MAX_BATCH_CHARS) break;
    batch.push(sent); size += length;
  }
  return batch;
}

async function seal(d: V2Deps, key: string): Promise<Sent | null> {
  const { c, localId } = splitV2(key);
  const b = bindingOf(d, c)!;
  const dirty = d.get().dirty[key], base = d.get().baseline[key];
  if (!dirty) return null;
  const baseSeq = base && base.seq > 0 ? base.seq : null;
  if (dirty.deleted) return base ? { key, hash: '', change: { c, id: base.opaqueId, v: base.v, baseSeq, deleted: true, blobs: [] } } : null;
  const item = b.get(localId);
  if (!item) return null;
  const packed = b.file ? b.file.pack(item) : { data: item.data, bytes: null };
  let data = packed.data;
  let file: Sent['file'];
  let blob: string | undefined;
  if (b.file) {
    const { [b.file.field]: _stale, ...rest } = data;
    data = rest;
    if (packed.bytes) {
      blob = (await blobIdOf(d.keys, reader(packed.bytes))).blobId;
      file = { id: blob, class: b.file.class, bytes: packed.bytes };
    } else if (b.file.keepWhenMissing) blob = base?.blob;
  }
  if (recordBytes(data) > specOf(c).maxRecordBytes) throw new SyncCryptoError('too-large');
  if (b.file && blob) data = { ...data, [b.file.field]: blob };
  const v = pushVersion(c, item.data, base?.v ?? 1);
  const sealed = await sealRecord(d.keys, c, { localId, v, updatedAt: Math.max(0, dirty.updatedAt), data });
  const blobs = [...(blob ? [blob] : []), ...(b.refs?.(item.data) ?? [])];
  return { key, hash: hashOf(item.data), at: Math.max(0, dirty.updatedAt), blob, file, change: { c, id: sealed.id, v, baseSeq, deleted: false, enc: sealed.enc, blobs } };
}

/** Uploads the files a batch names, and returns the changes whose files are on the server: a record never names a file that is not. */
async function uploadFiles(d: V2Deps, r: Round, batch: Sent[]): Promise<Sent[]> {
  const files = new Map(batch.flatMap((x) => (x.file ? [[x.file.id, x.file] as const] : [])));
  if (!files.size) return batch;
  const refused = new Map<string, 'over_quota' | 'too_large'>();
  try {
    const res = await d.api.prepare([...files.values()].map((f) => ({ id: f.id, class: f.class, bytes: encryptedBlobSize(f.bytes.length) })));
    for (const answer of res.items) {
      if (answer.status === 'over_quota' || answer.status === 'too_large') refused.set(answer.id, answer.status);
      else if (answer.status === 'upload') {
        const out = memorySink();
        await encryptBlob(d.keys, answer.id, reader(files.get(answer.id)!.bytes), out.sink);
        await d.api.upload(answer.url, out.bytes());
        await d.api.commit(answer.id);
      }
    }
  } catch (e) {
    if (!(e instanceof SyncLimited)) throw e;
    // No more files for now; records without one still go.
    r.noFiles = true; r.notice = e.message;
    return batch.filter((x) => { if (x.file) r.skip.add(x.key); return !x.file; });
  }
  const held = batch.filter((x) => x.file && refused.get(x.file.id) === 'over_quota').map((x) => x.key);
  if (held.length) d.set({ ...d.get(), dirty: waitForRoom(d.get().dirty, held, d.now()) });
  return batch.filter((x) => {
    const why = x.file && refused.get(x.file.id);
    if (!why) return true;
    r.skip.add(x.key);
    if (why === 'over_quota') r.quota = true; else r.tooLarge.add(x.key);
    return false;
  });
}

const waitForRoom = (dirty: V2State['dirty'], keys: string[], now: number): V2State['dirty'] => {
  const out = { ...dirty };
  for (const key of keys) if (out[key]) out[key] = { ...out[key]!, retryAt: now + QUOTA_RETRY_MS };
  return out;
};

/** Records the server's answers, and merges the records it would not take. */
async function settle(d: V2Deps, r: Round, batch: Sent[], results: SyncV2PushResult[]): Promise<void> {
  const answers = results.map((result, i) => ({ result, sent: batch[i]! }));
  const conflicts = answers.flatMap((a) => (a.result.status === 'conflict' ? [{ key: a.sent.key, current: a.result.current }] : []));

  unmarkSent(d, answers.flatMap((a) => (a.result.status === 'accepted' ? [] : [a.sent])));
  const state = d.get();
  const baseline = { ...state.baseline };
  let dirty = { ...state.dirty };
  // A delete went through, so there may be room again.
  if (answers.some((a) => a.result.status === 'accepted' && a.sent.change.deleted)) dirty = Object.fromEntries(Object.entries(dirty).map(([k, { retryAt: _, ...x }]) => [k, x]));
  for (const { result, sent } of answers) {
    const { key, change } = sent;
    if (result.status === 'accepted') {
      if (change.deleted) {
        delete baseline[key]; if (dirty[key]?.deleted) delete dirty[key];
        bindingOf(d, change.c)?.forgetRemoved?.(splitV2(key).localId);
        continue;
      }
      baseline[key] = { hash: sent.hash, seq: result.seq, opaqueId: change.id, v: change.v, at: sent.at, ...(sent.blob ? { blob: sent.blob } : {}) };
      const { c, localId } = splitV2(key);
      const now = bindingOf(d, c)?.get(localId);
      if (now && hashOf(now.data) === sent.hash) delete dirty[key]; // otherwise edited while it was on its way
    } else if (result.status === 'conflict') {
      r.conflicts.set(key, (r.conflicts.get(key) ?? 0) + 1);
    } else if (result.status === 'upgrade') {
      r.conflicts.set(key, (r.conflicts.get(key) ?? 0) + 1);
      const base = baseline[key] ?? { hash: '', seq: 0, opaqueId: change.id, v: change.v };
      baseline[key] = { ...base, v: result.currentV };
    } else {
      r.skip.add(key);
      if (result.status === 'quota') { r.quota = true; dirty = waitForRoom(dirty, [key], d.now()); } else r.tooLarge.add(key);
    }
  }
  d.set({ ...state, baseline, dirty });

  // Named by the key that was sent: a record new to this phone's baseline can still be answered with a delete, which says nothing itself.
  const known = opaqueIndex(d.get());
  for (const { key, current } of conflicts) known.set(`${current.c}:${current.id}`, key);
  const prepared = await inParallel(conflicts, PARALLEL, (x) => prepare(d, x.current, true, known));
  // A record whose other copy cannot be read or fetched is not overwritten: it waits.
  for (const p of prepared) if (p && (p.type === 'missing' || p.type === 'unreadable')) r.skip.add(p.key);
  commit(d, prepared, { conflict: true, full: false });
}

// ---- Taking

type Remote = { key: string; c: Binding['collection']; localId: string; seq: number; v: number; opaqueId: string; side: SyncSide; extra?: unknown; blob?: string };
type Prepared = ({ type: 'remote' } & Remote) | { type: 'missing'; key: string; seq: number } | { type: 'unreadable'; key: string; ref: string };

const opaqueIndex = (s: V2State) => new Map(Object.entries(s.baseline).map(([key, b]) => [`${splitV2(key).c}:${b.opaqueId}`, key]));

/** Everything slow about a record from the server: opening it and fetching its file. Null when there is nothing to do with it. */
async function prepare(d: V2Deps, item: SyncV2Item, conflict: boolean, known: Map<string, string>): Promise<Prepared | null> {
  const b = bindingOf(d, item.c);
  if (!b) return null; // a collection this version of the app does not have yet
  const ref = `${item.c}:${item.id}`;
  const have = known.get(ref);
  const base = have === undefined ? undefined : d.get().baseline[have];
  if (!conflict && base && item.seq <= base.seq) return null;
  const common = { c: item.c, seq: item.seq, v: item.v, opaqueId: item.id };
  if (item.deleted) {
    // A delete carries no ciphertext, so only the baseline (or what was just sent) can say which local item it means.
    if (have === undefined) return null;
    return { type: 'remote', key: have, localId: splitV2(have).localId, ...common, side: { v: item.v, updatedAt: 0, deviceId: item.device, data: null } };
  }
  let plain;
  try { plain = openRecord(d.keys, { c: item.c, id: item.id, v: item.v, enc: item.enc }); } catch (e) {
    if (e instanceof SyncCryptoError) return { type: 'unreadable', key: have ?? ref, ref };
    throw e;
  }
  const key = keyV2(item.c, plain.localId);
  let data = plain.data, extra: unknown, blob: string | undefined;
  if (b.file) {
    // The file's name is believed only from inside the sealed record, never from the server's list.
    const { [b.file.field]: name, ...rest } = data;
    data = rest;
    let bytes: Uint8Array | null = null;
    if (isSyncOpaqueId(name)) {
      blob = name;
      const local = b.get(plain.localId);
      const mine = local ? b.file.pack(local).bytes : null;
      if (mine && (await blobIdOf(d.keys, reader(mine))).blobId === name) bytes = mine;
      else {
        bytes = await download(d, name);
        if (!bytes) return { type: 'missing', key, seq: item.seq };
      }
    }
    try { ({ data, extra } = b.file.unpack(data, bytes)); } catch { return { type: 'unreadable', key, ref }; }
  }
  if (Object.keys(data).length === 0) return null; // never let an empty record replace a real one
  return { type: 'remote', key, localId: plain.localId, ...common, side: { v: item.v, updatedAt: plain.updatedAt, deviceId: item.device, data }, extra, blob };
}

async function download(d: V2Deps, id: string): Promise<Uint8Array | null> {
  const sealed = await d.api.getBlob(id);
  if (!sealed) return null;
  const out = memorySink();
  try { await decryptBlob(d.keys, id, reader(sealed), out.sink); } catch (e) {
    if (e instanceof SyncCryptoError) return null;
    throw e;
  }
  return out.bytes();
}

async function applyPulled(d: V2Deps, r: Round, res: SyncV2Response, full: boolean): Promise<void> {
  // Saved before the first chunk, so a pull cut short carries on as the same kind of pull.
  d.set({ ...d.get(), full });
  for (let i = 0; i < res.changes.length; i += APPLY_CHUNK) {
    const chunk = res.changes.slice(i, i + APPLY_CHUNK);
    const known = opaqueIndex(d.get());
    const prepared = await inParallel(chunk, PARALLEL, (item) => prepare(d, item, false, known));
    commit(d, prepared, { conflict: false, full });
    d.set({ ...d.get(), cursor: chunk.at(-1)!.seq });
  }
  d.set({ ...d.get(), cursor: res.cursor, full: full && res.more });
}

/**
 * Decides what each prepared record does to this phone, writes the stores and then the sync state. Synchronous from start to end: the
 * rider cannot edit in between, and the edit watcher is told these writes are not theirs.
 */
function commit(d: V2Deps, prepared: (Prepared | null)[], o: { conflict: boolean; full: boolean }): void {
  noteCarriedRemovals(d, prepared.flatMap((p) => (p ? [p.key] : [])));
  const state = d.get();
  const baseline = { ...state.baseline }, dirty = { ...state.dirty };
  const unreadable = new Set(state.unreadable);
  let retry = state.retry, retryFull = state.retryFull;
  const ops = new Map<Binding, BindingOp[]>();
  const add = (b: Binding, op: BindingOp) => { const l = ops.get(b); if (l) l.push(op); else ops.set(b, [op]); };
  // Run after the stores are written: the baseline records what the store then holds.
  const after: (() => void)[] = [];
  const taken = new Set(prepared.flatMap((p) => (p ? [p.key] : [])));
  /** A record carried over from plaintext sync that the cloud does have: the first pull must not forget it. */
  const met = (key: string) => { const b = baseline[key]; if (b?.legacy !== undefined) baseline[key] = { ...b, seen: true }; };

  for (const p of prepared) {
    if (!p) continue;
    if (p.type === 'unreadable') { unreadable.add(p.ref); met(p.key); continue; }
    if (p.type === 'missing') {
      met(p.key);
      if (!o.conflict) { retry = retry === null ? p.seq : Math.min(retry, p.seq); retryFull = retryFull || o.full; }
      continue;
    }
    unreadable.delete(`${p.c}:${p.opaqueId}`);
    const b = bindingOf(d, p.c)!;
    const local = b.get(p.localId);
    const base: Base | undefined = baseline[p.key], waiting = dirty[p.key];
    if (!o.conflict && base && p.seq <= base.seq) continue;
    const remote = p.side;
    // Removed here after the last time plaintext sync saw it, and the cloud's copy is no newer than the removal: the delete stands.
    // `resolveConflict` would call the cloud's copy an edit, which beats a delete, and bring it back.
    if (!local && waiting?.deleted && base?.legacy !== undefined && remote.data !== null && remote.updatedAt <= waiting.updatedAt) {
      baseline[p.key] = { hash: hashOf(remote.data), seq: p.seq, opaqueId: p.opaqueId, v: Math.max(p.v, base.v), at: remote.updatedAt, ...(p.blob ? { blob: p.blob } : {}) };
      dirty[p.key] = { ...waiting, meant: true };
      continue;
    }
    // Only a file's name is waiting: the rider changed nothing, so the other phone's edit or delete stands.
    const derived = !!waiting?.derived && !!local && waiting.hash === hashOf(local.data);
    const unchanged = derived || (!waiting && (!local || (!!base && base.hash === hashOf(local.data))));
    // Carried over as clean, but the cloud's copy is older than what plaintext sync last agreed on: this phone's may be the newer one.
    const older = base?.legacy !== undefined && !!local && remote.data !== null && remote.updatedAt < base.legacy;

    const blobField = (blob: string | undefined) => (blob ? { blob } : {});
    const takeRemote = () => {
      if (remote.data === null) {
        if (local) add(b, { type: 'remove', id: p.localId });
        delete baseline[p.key]; delete dirty[p.key];
        return;
      }
      const data = remote.data;
      // The server's record names no file but this phone has it (the sender had lost it): send it up.
      const lostFile = !p.blob && !!b.file?.keepWhenMissing && !!local && b.file.pack(local).bytes !== null;
      add(b, { type: 'put', id: p.localId, data, updatedAt: remote.updatedAt, extra: p.extra });
      after.push(() => {
        const stored = b.get(p.localId);
        // No baseline for what the store did not keep, or the next scan would call it deleted.
        if (!stored) { delete baseline[p.key]; delete dirty[p.key]; return; }
        // A file this phone's copy still names and the server's does not (see `keepMedia`) is sent back, or the server would purge it.
        const restore = lostFile || !!b.refs?.(stored.data).some((x) => !b.refs!(data).includes(x));
        baseline[p.key] = { hash: restore ? '' : hashOf(stored.data), seq: p.seq, opaqueId: p.opaqueId, v: p.v, at: remote.updatedAt, ...blobField(p.blob) };
        if (restore) dirty[p.key] = { updatedAt: remote.updatedAt, deleted: false, hash: hashOf(stored.data), derived: true };
        else delete dirty[p.key];
      });
    };

    // Another phone's delete reached the cloud before this untouched carried-over copy did: without this, sending it back would undo the delete.
    const deletedElsewhere = remote.data === null && !!waiting?.carried && !!local && waiting.hash === hashOf(local.data);

    if ((unchanged && !older) || deletedElsewhere) { takeRemote(); continue; }

    const mine: SyncSide = {
      v: local ? pushVersion(p.c, local.data, base?.v ?? 1) : (base?.v ?? 1),
      updatedAt: waiting?.updatedAt ?? local?.updatedAt ?? base?.legacy ?? d.now(),
      deviceId: d.deviceId,
      data: local?.data ?? null,
    };
    const outcome = resolveConflict(p.c, p.localId, mine, remote);
    const agreed = (): Base => ({
      hash: remote.data === null ? '' : hashOf(remote.data), seq: p.seq, opaqueId: p.opaqueId, v: Math.max(p.v, base?.v ?? 1), at: remote.updatedAt,
      ...blobField(p.blob ?? base?.blob),
    });

    if (outcome.type === 'upgrade') {
      // Deleted here, or already the same: nothing of the newer app's is rewritten, so it can be taken.
      if (!local || stableStringify(local.data) === stableStringify(remote.data)) { takeRemote(); continue; }
      // `seq` is left behind on purpose: after an update the push conflicts again and the two are merged.
      baseline[p.key] = { ...(base ?? { seq: 0 }), hash: '', opaqueId: p.opaqueId, v: p.v, ...(base?.legacy !== undefined ? { seen: true as const } : {}) };
      dirty[p.key] = { updatedAt: mine.updatedAt, deleted: false };
    } else if (outcome.type === 'take-remote') takeRemote();
    else if (outcome.type === 'keep-local') {
      const kept = local && withFileName(b, local.data, remote.data);
      if (kept && kept !== local.data) add(b, { type: 'put', id: p.localId, data: kept, updatedAt: mine.updatedAt });
      baseline[p.key] = agreed();
      dirty[p.key] = { updatedAt: mine.updatedAt, deleted: !local, ...(kept ? { hash: hashOf(kept) } : {}) };
    } else if (outcome.type === 'merged') {
      add(b, { type: 'put', id: p.localId, data: withFileName(b, outcome.side.data, remote.data), updatedAt: outcome.side.updatedAt });
      baseline[p.key] = agreed();
      dirty[p.key] = { updatedAt: outcome.side.updatedAt, deleted: false };
    } else {
      // Two copies of a ride: this phone's goes under a new id, the server's under the ride's own.
      const bytes = local && b.file ? b.file.pack(local).bytes : null;
      const data = outcome.copy.data;
      const copy = copyId(b, outcome.copyId, data, bytes, baseline, taken);
      const copyKey = keyV2(p.c, copy.id);
      taken.add(copyKey);
      if (!copy.exists) add(b, { type: 'put', id: copy.id, data, updatedAt: outcome.copy.updatedAt, extra: b.file?.unpack(data, bytes).extra });
      if (!baseline[copyKey]) {
        // A placeholder (seq 0): it only carries the file's name to the copy when this phone has lost the file itself.
        if (!bytes && base?.blob) baseline[copyKey] = { hash: '', seq: 0, opaqueId: opaqueId(d.keys, p.c, copy.id), v: outcome.copy.v, blob: base.blob };
        dirty[copyKey] = { updatedAt: outcome.copy.updatedAt, deleted: false };
      }
      takeRemote();
    }
  }

  whileApplying(() => { for (const [b, list] of ops) b.apply(list); });
  for (const f of after) f();
  d.set({ ...state, baseline, dirty, unreadable: [...unreadable], retry, retryFull });
}

/** This phone's copy wins, but a file's name only the other copy has is kept: sent without it, the server would purge the file. */
function withFileName(b: Binding, data: SyncData, other: SyncData | null): SyncData {
  const name = other?.[MEDIA_BLOB_FIELD];
  return b.refs && name !== undefined && data[MEDIA_BLOB_FIELD] === undefined ? { ...data, [MEDIA_BLOB_FIELD]: name } : data;
}

/** An id for the second copy of a ride that overwrites nothing: the same copy again is reused, a different one under that id is left alone. */
function copyId(b: Binding, first: string, data: SyncData, bytes: Uint8Array | null, baseline: V2State['baseline'], taken: Set<string>): { id: string; exists: boolean } {
  for (let n = 1; n < OTHER_ID_TRIES; n++) {
    const id = n === 1 ? first : `${first.slice(0, 72)}~${n}`;
    const key = keyV2(b.collection, id);
    if (taken.has(key)) continue;
    const there: Item | undefined = b.get(id);
    if (!there) { if (!baseline[key]) return { id, exists: false }; continue; }
    const theirs = b.file?.pack(there).bytes ?? null;
    if (stableStringify(there.data) === stableStringify(data) && sameBytes(theirs, bytes)) return { id, exists: true };
  }
  throw new Error('This ride has too many copies to keep another.');
}

/** Notes, among these keys, the carried-over records removed by hand that no scan has seen yet (the move runs without the edit watcher). */
function noteCarriedRemovals(d: V2Deps, keys: string[]): void {
  const s = d.get();
  const found = carriedRemovals(s.baseline, s.dirty, keys, (key) => {
    const { c, localId } = splitV2(key);
    const b = bindingOf(d, c);
    const at = b?.removedAt?.(localId);
    return at !== undefined && !b!.get(localId) ? at : undefined;
  });
  if (Object.keys(found).length) d.set({ ...s, dirty: { ...s.dirty, ...found } });
}

/** The first full pull is done. What was carried over from plaintext sync and is not in the cloud is sent as new. */
function finishJoin(d: V2Deps): void {
  noteCarriedRemovals(d, Object.keys(d.get().baseline));
  const s = d.get();
  const bound = new Set<string>(d.bindings.map((b) => b.collection));
  const baseline = { ...s.baseline }, dirty = { ...s.dirty };
  for (const [key, b] of Object.entries(baseline)) {
    const { c, localId } = splitV2(key);
    if (b.legacy === undefined || b.seq > 0 || b.seen || !bound.has(c)) continue;
    const binding = d.bindings.find((x) => x.collection === c)!;
    // Removed here and not in the cloud copy yet: the delete still goes up, or the copy another phone sends would stay.
    if (dirty[key]?.deleted && dirty[key]!.meant && !binding.get(localId)) { baseline[key] = { ...b, sent: true }; continue; }
    const item = binding.get(localId);
    delete baseline[key]; delete dirty[key];
    if (!item || hashOf(item.data) !== b.hash) continue;
    // Unchanged since plaintext sync, so it is sent dated then, not now: another phone may hold a later edit the cloud has not seen.
    dirty[key] = { updatedAt: item.updatedAt ?? b.legacy, deleted: false, hash: b.hash, carried: true };
    // Still marked as carried over: removed before it is up, the delete must still be sent, and win over another phone's untouched copy.
    baseline[key] = { ...b, hash: '' };
  }
  d.set({ ...s, baseline, dirty, joined: true, full: false });
}

/** Deletes this phone had not seen were purged from the server: compare with what is there, then pull everything again. */
async function resync(d: V2Deps): Promise<void> {
  await reconcile(d);
  d.set({ ...d.get(), cursor: 0, full: true, resyncDue: false, retry: null, retryFull: false });
}

/**
 * The manifest says what is still on the server; what the baseline has and it does not was deleted, unless that would remove so much that
 * a fault is likelier.
 */
async function reconcile(d: V2Deps): Promise<void> {
  const live = new Set<string>();
  for (let after: number | null = 0; after !== null; ) {
    const page: SyncV2Manifest = await d.api.manifest(after);
    for (const i of page.items) live.add(`${i.c}:${i.id}`);
    after = page.next;
  }
  // The manifest names no key, and a new cloud copy lists none of this phone's records. Asked after it was read: a replaced key never
  // comes back, so a key still accepted now was the key the manifest was read under. Throws otherwise, and nothing is removed.
  await call(d, { since: d.get().cursor, full: true, push: [], limit: 1 });
  const s = d.get();
  const baseline = { ...s.baseline }, dirty = { ...s.dirty };
  const bindings = new Map<string, Binding>(d.bindings.map((b) => [b.collection, b]));
  const known = Object.keys(baseline).filter((k) => bindings.has(splitV2(k).c) && baseline[k]!.seq > 0 && !baseline[k]!.gone);
  const missing = known.filter((k) => !live.has(`${splitV2(k).c}:${baseline[k]!.opaqueId}`));
  // An empty manifest is what a wiped server looks like.
  const refused = live.size === 0 ? new Set(missing) : heldKeys(missing, known, new Set());
  const ops = new Map<Binding, BindingOp[]>();
  let held = 0;
  for (const key of missing) {
    const { c, localId } = splitV2(key);
    const b = bindings.get(c)!, base = baseline[key]!;
    const local = b.get(localId);
    if (!local) { delete baseline[key]; delete dirty[key]; continue; }
    const waiting = dirty[key], hash = hashOf(local.data);
    const derived = !!waiting?.derived && waiting.hash === hash;
    // Edited since: it goes up again. Marked as changed, or editing it back to what was last agreed would read as nothing to send while
    // the server no longer has it.
    if (!derived && (waiting || base.hash !== hash)) { baseline[key] = { ...base, hash: '' }; continue; }
    delete dirty[key];
    if (refused.has(key)) { baseline[key] = { ...base, gone: true }; held += 1; continue; }
    delete baseline[key];
    const list = ops.get(b);
    if (list) list.push({ type: 'remove', id: localId }); else ops.set(b, [{ type: 'remove', id: localId }]);
  }
  whileApplying(() => { for (const [b, list] of ops) b.apply(list); });
  d.set({ ...s, baseline, dirty, held: s.held + held, checkDue: false });
}

// ---- Small helpers

const reader = (bytes: Uint8Array): ByteReader => {
  let at = 0;
  return { read: async (n) => { const out = bytes.subarray(at, at + n); at += out.length; return out; } };
};

function memorySink() {
  const parts: Uint8Array[] = [];
  const sink: ByteSink = { write: async (b) => { parts.push(b.slice()); }, commit: () => {}, discard: () => { parts.length = 0; } };
  return {
    sink,
    bytes: () => {
      const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
      return all;
    },
  };
}

const sameBytes = (a: Uint8Array | null, b: Uint8Array | null) => (a === null || b === null ? a === b : a.length === b.length && a.every((x, i) => x === b[i]));

/** Runs `f` over `items`, at most `limit` at a time, keeping their order. The first failure stops the rest and is thrown. */
async function inParallel<T, R>(items: T[], limit: number, f: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0, failed = false;
  const worker = async () => {
    while (!failed && next < items.length) { const i = next++; try { out[i] = await f(items[i]!); } catch (e) { failed = true; throw e; } }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
