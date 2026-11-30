/**
 * The media queue (docs/sync-design.md): journal photos, voice notes and document photos, as encrypted files beside their records.
 * A record names its file (`mediaBlob`); this sends the files this phone has and fetches the ones it lacks. Rules:
 * - Nothing moves unless the rider switched it on here; every step asks again.
 * - A name is written only onto a record that is in step with the server, and the file goes up only after that record has.
 * - A file made on this phone is never overwritten or deleted. Only a copy fetched from the cloud, untouched since, is replaced.
 * - What it knows is saved after each file, and the server is asked again before anything is sent, so a killed app carries on.
 */
import { SYNC_V2_LIMITS, canSyncMedia, isSyncOpaqueId, specOf, type SyncData } from '@moto-trails/domain';
import { SyncCryptoError, blobIdOf, decryptBlob, encryptBlob, encryptedBlobSize, type SyncKeys } from '@/lib/syncCrypto';
import type { MediaItem, MediaWaiting, useMediaQueue } from '@/store/mediaQueue';
import { whileApplying } from '../applying';
import { MEDIA_BLOB_FIELD, type Binding } from '../binding';
import type { SyncV2Api } from '../runSyncV2';
import { hashOf } from '../syncCore';
import { keyV2, type V2State } from '../syncCoreV2';
import type { MediaDevice, MediaRef, Network } from './device';

export type MediaApi = Pick<SyncV2Api, 'prepare' | 'commit'> & {
  /** A signed download address, or null when the server has no such file. */
  blobUrl(id: string): Promise<string | null>;
};

type Queue = ReturnType<typeof useMediaQueue.getState>;

export type MediaDeps = {
  api: MediaApi;
  /** The encrypted engine's bindings; only the two with files are used. */
  bindings: Binding[];
  keys: SyncKeys;
  device: MediaDevice;
  network(): Promise<Network>;
  queue: { get(): Queue; set(patch: Partial<Queue>): void };
  /** The engine's state. May throw to stop a run whose account or cloud copy has gone. */
  v2: { get(): V2State; set(s: V2State): void };
  /** A round of records, so the names just written reach the server. */
  syncRecords(): Promise<unknown>;
  /** Aborted when the switch goes off, to cut a transfer short. */
  signal: AbortSignal;
  now(): number;
};

/**
 * Files named in one go, and goes in one run. Each go costs a record round (the server allows 120 calls an hour) and two preparations
 * (300 an hour); what is left waits for the next run.
 */
export const MEDIA_BATCH = 25;
export const MAX_BATCHES = 4;
/** How often the server is asked whether it still has a file this phone sent. */
export const RECHECK_MS = 7 * 86_400_000;
/** A full cloud is not asked again for this long. */
export const FULL_RETRY_MS = 3_600_000;
const FIRST_RETRY_MS = 60_000, MAX_RETRY_MS = 6 * 3_600_000;
/** After this many transfers fail in a row the connection is the problem: the rest wait for the next run. */
const MAX_FAILURES = 3;
/** Ids become file names, and they can arrive from another phone: nothing that could leave the media folder. */
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

class Stopped extends Error {}
/** The server could not be reached or refused: not one file's fault, so the run ends. */
class ApiDown extends Error { constructor(readonly reason: unknown) { super('api'); } }

type Entry = { key: string; b: Binding; id: string; ref: MediaRef; data: SyncData; blob: string | undefined };

/** Every record that has, or could have, a file. */
function entries(bindings: Binding[]): Entry[] {
  return bindings.flatMap((b) => {
    if (b.collection !== 'journal_entry' && b.collection !== 'document') return [];
    return b.list().flatMap((item): Entry[] => {
      const kind = b.collection === 'document' ? 'doc' : item.data.kind;
      if ((kind !== 'doc' && kind !== 'photo' && kind !== 'voice') || !SAFE_ID.test(item.id)) return [];
      const name = item.data[MEDIA_BLOB_FIELD];
      return [{ key: keyV2(b.collection, item.id), b, id: item.id, ref: { kind, id: item.id }, data: item.data, blob: isSyncOpaqueId(name) ? name : undefined }];
    });
  });
}

/** The record as it is now, when the server holds exactly this: nothing waiting, nothing newer than this app. */
function inStep(d: MediaDeps, e: Entry): { data: SyncData; blob: unknown } | null {
  const item = e.b.get(e.id), s = d.v2.get(), base = s.baseline[e.key];
  if (!item || !base || base.seq <= 0 || base.gone || s.dirty[e.key] || base.v > specOf(e.b.collection).v || base.hash !== hashOf(item.data)) return null;
  return { data: item.data, blob: item.data[MEDIA_BLOB_FIELD] };
}

const itemOf = (d: MediaDeps, key: string): MediaItem | undefined => d.queue.get().items[key];
const put = (d: MediaDeps, key: string, item: MediaItem) => d.queue.set({ items: { ...d.queue.get().items, [key]: item } });

const signature = (stamp: string | null, blob: string | undefined) => `${stamp ?? ''}|${blob ?? ''}`;
const waits = (d: MediaDeps, x: MediaItem | undefined, on: string) => !!x?.wait && x.wait.on === on && x.wait.until > d.now();
function failed(d: MediaDeps, key: string, on: string, from: MediaItem['from']): void {
  const old = itemOf(d, key);
  const tries = old?.wait?.on === on ? old.wait.tries + 1 : 1;
  put(d, key, { ...(old ?? { from }), problem: 'failed', wait: { on, tries, until: d.now() + Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (tries - 1)) } });
}

const on = (d: MediaDeps) => d.queue.get().enabled && !d.signal.aborted && canSyncMedia();

/** Throws unless a file may move right now. */
async function gate(d: MediaDeps): Promise<void> {
  if (!on(d)) throw new Stopped();
  const network = await d.network();
  if (!on(d)) throw new Stopped();
  const wifiOnly = d.queue.get().wifiOnly;
  const waiting: MediaWaiting = network === 'none' ? 'offline' : !wifiOnly || network === 'wifi' ? null : network === 'unknown' ? 'no_network_info' : 'wifi';
  if (d.queue.get().waiting !== waiting) d.queue.set({ waiting });
  if (waiting) throw new Stopped();
}

async function api<T>(call: Promise<T>): Promise<T> {
  try { return await call; } catch (e) { throw new ApiDown(e); }
}

/** One run over everything. Throws what stopped it when that is the server's doing (`SyncLimited`, `SyncKeyRejected`, no signal). */
export async function runMedia(d: MediaDeps): Promise<void> {
  if (!on(d)) return;
  const state = d.v2.get();
  const mine = d.bindings.filter((b) => b.collection === 'journal_entry' || b.collection === 'document');
  // Before the first full pull the records are not known to be the cloud's, and an unread store would look like everything deleted.
  if (!state.joined || state.problem || state.keyId !== d.keys.keyId || !mine.every((b) => b.ready())) return;
  // Another cloud copy (a reset, or another account): the rider turned the switch on for the old one, so it goes off.
  const { allowed } = d.queue.get();
  if (allowed && allowed !== d.keys.keyId) { d.queue.set({ enabled: false }); return; }
  if (!allowed) d.queue.set({ allowed: d.keys.keyId });
  // Another cloud copy holds none of what was sent.
  if (d.queue.get().keyId !== d.keys.keyId) d.queue.set({ keyId: d.keys.keyId, items: {}, fullUntil: 0 });
  d.queue.set({ notice: null });
  d.device.clearTemp();
  forget(d);
  const run = { failures: 0 };
  try {
    await gate(d);
    await recheck(d);
    await upload(d, run);
    await download(d, run);
  } catch (e) {
    if (e instanceof ApiDown) throw e.reason;
    if (!(e instanceof Stopped)) throw e;
  } finally {
    if (d.queue.get().enabled) count(d);
  }
}

/** Drops what is known about records that are gone. The files are not this queue's to delete. */
function forget(d: MediaDeps): void {
  const live = new Set(entries(d.bindings).map((e) => e.key));
  const items = d.queue.get().items;
  const gone = Object.keys(items).filter((k) => !live.has(k));
  if (!gone.length) return;
  const kept = { ...items };
  for (const k of gone) delete kept[k];
  d.queue.set({ items: kept });
}

/** The cloud can lose a file (a record that stopped naming it for a day): ask now and then, and send it again. */
async function recheck(d: MediaDeps): Promise<void> {
  const due = entries(d.bindings).flatMap((e) => {
    const x = itemOf(d, e.key);
    return x?.done && !x.foreign && x.blob && x.blob === e.blob && x.size && d.now() - (x.checkedAt ?? 0) >= RECHECK_MS && d.device.stamp(e.ref) === x.stamp ? [{ key: e.key, id: x.blob, size: x.size }] : [];
  }).slice(0, SYNC_V2_LIMITS.maxPrepare);
  if (!due.length) return;
  const res = await api(d.api.prepare(unique(due).map((x) => ({ id: x.id, class: 'media' as const, bytes: x.size }))));
  const status = new Map(res.items.map((i) => [i.id, i.status]));
  for (const x of due) {
    const old = itemOf(d, x.key);
    if (!old) continue;
    const { done: _, ...rest } = old;
    put(d, x.key, status.get(x.id) === 'ready' ? { ...old, checkedAt: d.now() } : rest);
  }
}

const unique = <T extends { id: string }>(list: T[]) => [...new Map(list.map((x) => [x.id, x])).values()];

type Ready = { e: Entry; stamp: string; uri: string; blob: string; size: number };

/** Whether this phone's file might need sending or naming. */
function wantsUpload(d: MediaDeps, e: Entry): string | null {
  const stamp = d.device.stamp(e.ref);
  if (stamp === null) return null;
  const x = itemOf(d, e.key);
  if (x?.blob !== undefined) {
    const changed = x.stamp !== stamp;
    // A fetched copy that another phone has since replaced: that is a download.
    if (!changed && e.blob !== undefined && e.blob !== x.blob) {
      if (x.from === 'cloud' && !x.foreign) return null;
      if (!x.foreign || x.blob !== e.blob) { put(d, e.key, { from: x.from, stamp, blob: e.blob, done: true, foreign: true }); return null; }
    }
    if (!changed && e.blob === x.blob && (x.done || x.foreign)) return null;
  }
  if (x?.problem === 'too_large' && x.stamp === stamp) return null;
  if (waits(d, x, signature(stamp, e.blob))) return null;
  return stamp;
}

async function upload(d: MediaDeps, run: { failures: number }): Promise<void> {
  const seen = new Set<string>();
  for (let go = 0; go < MAX_BATCHES; go++) {
    await gate(d);
    const batch: Ready[] = [];
    for (const e of entries(d.bindings)) {
      if (batch.length >= MEDIA_BATCH) break;
      if (seen.has(e.key) || !inStep(d, e)) continue;
      const stamp = wantsUpload(d, e);
      if (stamp === null) continue;
      // A full cloud takes no new names; a file it already holds under its name can still be confirmed.
      if (d.queue.get().fullUntil > d.now() && e.blob === undefined) continue;
      seen.add(e.key);
      const found = await identify(d, e, stamp, run);
      if (found) batch.push(found);
    }
    if (!batch.length) return;
    // Names that could not be sent as records mean the next ones would not go either.
    if (!(await name(d, batch))) return;
    await send(d, batch, run);
  }
}

/** The file to send and its cloud name. Null when there is nothing to do with it. */
async function identify(d: MediaDeps, e: Entry, stamp: string, run: { failures: number }): Promise<Ready | null> {
  await gate(d);
  const x = itemOf(d, e.key);
  try {
    const uri = await d.device.outgoing(e.ref, stamp);
    const { blobId, bytes } = await d.device.read(uri, (source) => blobIdOf(d.keys, source));
    // The record names other bytes and nothing says this phone's are newer: both are left as they are.
    if (x?.blob === undefined && e.blob !== undefined && e.blob !== blobId) {
      put(d, e.key, { from: 'here', stamp, blob: e.blob, done: true, foreign: true });
      d.device.dropOutgoing(e.ref);
      return null;
    }
    // Switched off while the smaller copy was being made: it must not stay behind.
    if (!on(d)) { d.device.dropOutgoing(e.ref); throw new Stopped(); }
    return { e, stamp, uri, blob: blobId, size: encryptedBlobSize(bytes) };
  } catch (err) {
    if (err instanceof Stopped) throw err;
    if (err instanceof SyncCryptoError && err.code === 'too-large') put(d, e.key, { from: x?.from ?? 'here', stamp, problem: 'too_large' });
    else { run.failures += 1; failed(d, e.key, signature(stamp, e.blob), x?.from ?? 'here'); }
    return null;
  }
}

/** Asks the server for room, and refusals are remembered. */
async function room(d: MediaDeps, files: Ready[]) {
  const res = await api(d.api.prepare(unique(files.map((f) => ({ id: f.blob, size: f.size }))).map((f) => ({ id: f.id, class: 'media' as const, bytes: f.size }))));
  const answers = new Map(res.items.map((i) => [i.id, i]));
  return files.flatMap((f) => {
    const answer = answers.get(f.blob);
    if (!answer) return [];
    if (answer.status === 'over_quota' || answer.status === 'too_large') {
      const old = itemOf(d, f.e.key);
      if (answer.status === 'over_quota') d.queue.set({ fullUntil: d.now() + FULL_RETRY_MS });
      // Waited out under the name the record carries now, or a file already named would be asked about every run.
      const named = f.e.b.get(f.e.id)?.data[MEDIA_BLOB_FIELD];
      put(d, f.e.key, answer.status === 'too_large'
        ? { from: old?.from ?? 'here', stamp: f.stamp, problem: 'too_large' }
        : { ...(old ?? { from: 'here' }), problem: 'quota', wait: { on: signature(f.stamp, typeof named === 'string' ? named : undefined), tries: 1, until: d.now() + FULL_RETRY_MS } });
      return [];
    }
    return [{ file: f, answer }];
  });
}

/** Writes each new name onto its record, once the server has room for the file, and sends the records. False when they did not go. */
async function name(d: MediaDeps, batch: Ready[]): Promise<boolean> {
  // A file whose record already names it only needs noting.
  for (const f of batch) if (f.e.blob === f.blob) note(d, f, false);
  const fresh = batch.filter((f) => f.e.blob !== f.blob);
  if (!fresh.length) return true;
  await gate(d);
  const given = await room(d, fresh);
  if (!on(d)) throw new Stopped();
  const written: Ready[] = [];
  for (const { file } of given) {
    const { e } = file;
    // Checked and written with no await between: an edit or a delete made meanwhile is left alone.
    const now = inStep(d, e);
    if (!now || now.blob !== e.blob || d.device.stamp(e.ref) !== file.stamp) continue;
    whileApplying(() => e.b.apply([{ type: 'put', id: e.id, data: { ...now.data, [MEDIA_BLOB_FIELD]: file.blob }, updatedAt: d.now() }]));
    const s = d.v2.get(), stored = e.b.get(e.id);
    if (!stored) continue;
    d.v2.set({ ...s, dirty: { ...s.dirty, [e.key]: { updatedAt: s.baseline[e.key]!.at ?? 0, deleted: false, hash: hashOf(stored.data), derived: true } } });
    note(d, file, false);
    written.push(file);
  }
  if (!written.length) return true;
  await d.syncRecords();
  return written.some((f) => !d.v2.get().dirty[f.e.key]);
}

function note(d: MediaDeps, f: Ready, done: boolean): void {
  const from = itemOf(d, f.e.key)?.stamp === f.stamp ? itemOf(d, f.e.key)!.from : 'here';
  put(d, f.e.key, { from, stamp: f.stamp, blob: f.blob, size: f.size, ...(done ? { done: true as const, checkedAt: d.now() } : {}) });
}

/** Uploads the files whose records are on the server under their names. */
async function send(d: MediaDeps, batch: Ready[], run: { failures: number }): Promise<void> {
  const named = () => batch.filter((f) => inStep(d, f.e)?.blob === f.blob);
  const waiting = named();
  if (!waiting.length) return;
  await gate(d);
  const sent = new Set<string>();
  for (const { file, answer } of await room(d, waiting)) {
    if (answer.status === 'upload' && !sent.has(file.blob)) {
      await gate(d);
      // Deleted or changed since: not sent.
      if (inStep(d, file.e)?.blob !== file.blob || d.device.stamp(file.e.ref) !== file.stamp) continue;
      const temp = d.device.temp(`up-${file.blob}.enc`);
      try {
        await d.device.read(file.uri, (source) => encryptBlob(d.keys, file.blob, source, temp.sink()));
        await gate(d);
        await d.device.put(answer.url, temp.uri, d.signal);
        if (!on(d)) throw new Stopped();
        await d.api.commit(file.blob);
        run.failures = 0;
      } catch (e) {
        if (e instanceof Stopped || !on(d)) throw new Stopped();
        failed(d, file.e.key, signature(file.stamp, file.blob), 'here');
        if (++run.failures >= MAX_FAILURES) throw new Stopped();
        continue;
      } finally { temp.remove(); }
    }
    if (!on(d)) throw new Stopped();
    sent.add(file.blob);
    note(d, file, true);
    d.device.dropOutgoing(file.e.ref);
    d.queue.set({ status: { ...d.queue.get().status, sent: d.queue.get().status.sent + 1 } });
  }
}

/** What has to be fetched for a record: its file is missing, or it is an untouched fetched copy of an older one. */
function wantsDownload(d: MediaDeps, e: Entry): { stamp: string | null } | null {
  if (!e.blob) return null;
  const stamp = d.device.stamp(e.ref), x = itemOf(d, e.key);
  if (stamp !== null && !(x && x.from === 'cloud' && !x.foreign && x.stamp === stamp && x.blob !== e.blob)) return null;
  return { stamp };
}

async function download(d: MediaDeps, run: { failures: number }): Promise<void> {
  for (const e of entries(d.bindings)) {
    const want = wantsDownload(d, e);
    if (!want) continue;
    const blob = e.blob!, mark = signature(want.stamp, blob);
    if (waits(d, itemOf(d, e.key), mark)) continue;
    await gate(d);
    const url = await api(d.api.blobUrl(blob));
    // Not there yet: the phone that has it is still sending.
    if (url === null) { failed(d, e.key, mark, 'cloud'); continue; }
    const sealed = d.device.temp(`down-${blob}.enc`), plain = d.device.temp(`down-${blob}.part`);
    try {
      await gate(d);
      await d.device.get(url, sealed.uri, d.signal);
      await d.device.read(sealed.uri, (source) => decryptBlob(d.keys, blob, source, plain.sink()));
      if (!on(d)) throw new Stopped();
      // Still wanted: the record is there and names the same file. A deleted entry must not get its file back.
      if (e.b.get(e.id)?.data[MEDIA_BLOB_FIELD] !== blob || !d.device.place(plain, e.ref, want.stamp)) continue;
      put(d, e.key, { from: 'cloud', blob, stamp: d.device.stamp(e.ref)!, done: true, checkedAt: d.now() });
      run.failures = 0;
    } catch (err) {
      if (err instanceof Stopped || !on(d)) throw new Stopped();
      failed(d, e.key, mark, 'cloud');
      if (++run.failures >= MAX_FAILURES) throw new Stopped();
    } finally { sealed.remove(); plain.remove(); }
  }
}

function count(d: MediaDeps): void {
  const status = { send: 0, fetch: 0, tooLarge: 0, sent: d.queue.get().status.sent };
  for (const e of entries(d.bindings)) {
    const stamp = d.device.stamp(e.ref), x = itemOf(d, e.key);
    if (wantsDownload(d, e)) status.fetch += 1;
    else if (stamp === null) continue;
    else if (x?.problem === 'too_large' && x.stamp === stamp) status.tooLarge += 1;
    else if (!(x?.done && x.stamp === stamp && x.blob === e.blob)) status.send += 1;
  }
  d.queue.set({ status });
}
