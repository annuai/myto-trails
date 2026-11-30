// The media queue over the real journal and profile stores, bindings and engine, with the memory server. Each phone is its own copy of
// every module, and its files are in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNC_V2_LIMITS } from '@moto-trails/domain';
import { rng } from '../../../../../../packages/domain/src/sync/testRandom';
import type { ByteSink } from '@/lib/syncCrypto';
import { createCloud, testKey, type Cloud } from '../testFakes';
import type { MediaDevice, MediaRef, Network } from './device';
import { MAX_BATCHES, MEDIA_BATCH, type MediaApi } from './runMedia';

const m = vi.hoisted(() => ({ mem: new Map<string, string>(), removed: [] as string[] }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => m.mem.get(k) ?? null,
  setItem: async (k: string, v: string) => { m.mem.set(k, v); },
  removeItem: async (k: string) => { m.mem.delete(k); },
} }));
vi.mock('@/lib/journalMedia', () => ({ removeMedia: (id: string) => { m.removed.push(id); }, removeAllMedia: () => {} }));
vi.mock('@/store/location', () => ({ useLocation: { getState: () => ({}) } }));
vi.mock('@/store/recorder', () => ({ useRecorder: { getState: () => ({}) } }));

const KEY = testKey(1);
const clock = { t: 1_700_000_000_000 };
beforeEach(() => { m.removed.length = 0; vi.spyOn(Date, 'now').mockImplementation(() => clock.t); });
afterEach(() => vi.restoreAllMocks());
const tick = (ms = 1000) => { clock.t += ms; };
/** Longer than any back-off. */
const LATER = 7 * 3_600_000;

const bytes = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);
/** A "photo" above this is large, and its sync copy is its first half. */
const LARGE = 200_000;

function createDisk() {
  const files = new Map<string, { data: Uint8Array; at: number }>();
  const temps = new Map<string, Uint8Array>();
  let version = 0;
  const name = (r: MediaRef) => `file:${r.kind}:${r.id}`;
  const all = (uri: string) => files.get(uri)?.data ?? temps.get(uri);
  const hooks: { put?: (url: string) => void | Promise<void>; get?: () => void | Promise<void> } = {};
  const sizes: number[] = [];
  let cloud: Cloud;
  const device: MediaDevice = {
    stamp: (r) => { const f = files.get(name(r)); return f ? `${f.data.length}:${f.at}` : null; },
    async outgoing(r, stamp) {
      const f = files.get(name(r));
      if (!f) throw new Error('missing');
      if (r.kind === 'voice' || f.data.length <= LARGE) return name(r);
      const copy = `copy:${r.kind}:${r.id}:${stamp}`;
      if (!temps.has(copy)) temps.set(copy, f.data.slice(0, f.data.length / 2));
      return copy;
    },
    dropOutgoing: (r) => { for (const k of temps.keys()) if (k.startsWith(`copy:${r.kind}:${r.id}:`)) temps.delete(k); },
    async read(uri, fn) {
      const data = all(uri);
      if (!data) throw new Error(`no file ${uri}`);
      let at = 0;
      return fn({ read: async (n) => { sizes.push(n); const out = data.subarray(at, at + n); at += out.length; return out; } });
    },
    temp(id) {
      const uri = `temp:${id}`;
      return {
        uri,
        sink: (): ByteSink => { const parts: number[] = []; return { write: async (b) => { for (const x of b) parts.push(x); }, commit: () => { temps.set(uri, Uint8Array.from(parts)); }, discard: () => { temps.delete(uri); } }; },
        remove: () => { temps.delete(uri); },
      };
    },
    async put(url, uri) { await hooks.put?.(url); const r = cloud.server.uploadBlob(url.slice('memory:'.length), temps.get(uri)!); if (r !== 'ok') throw new Error(r); },
    async get(url, uri) { await hooks.get?.(); temps.set(uri, cloud.server.getBlob(url.slice('memory:'.length))!); },
    place(from, r, expected) {
      if (device.stamp(r) !== expected) return false;
      files.set(name(r), { data: temps.get(from.uri)!, at: ++version });
      temps.delete(from.uri);
      return true;
    },
    clearTemp: () => { for (const k of temps.keys()) if (k.startsWith('temp:')) temps.delete(k); },
    clearAll: () => temps.clear(),
  };
  return {
    device, files, temps, hooks, sizes,
    attach: (c: Cloud) => { cloud = c; },
    write: (r: MediaRef, data: Uint8Array) => { files.set(name(r), { data, at: ++version }); },
    data: (r: MediaRef) => files.get(name(r))?.data,
    drop: (r: MediaRef) => { files.delete(name(r)); },
  };
}

async function createPhone(deviceId: string, cloud: Cloud) {
  m.mem.clear();
  vi.resetModules();
  const bound = await import('../bindings');
  const { runSyncV2 } = await import('../runSyncV2');
  const core = await import('../syncCoreV2');
  const media = await import('./runMedia');
  const { deriveSyncKeys } = await import('@/lib/syncCrypto');
  const { useMediaQueue } = await import('@/store/mediaQueue');
  const { useJournal } = await import('@/store/journal');
  const { useProfile } = await import('@/store/profile');
  await vi.waitFor(() => expect([...bound.boundStores, useMediaQueue].every((s) => s.persist.hasHydrated())).toBe(true));
  const keys = deriveSyncKeys(KEY);
  let v2 = core.initialV2(KEY.userId, KEY.keyId);
  const disk = createDisk();
  disk.attach(cloud);
  const calls = { prepare: 0, commit: 0, url: 0 };
  const fail: { prepare?: () => void; commit?: () => void; url?: () => void } = {};
  const api: MediaApi = {
    async prepare(items) { calls.prepare += 1; fail.prepare?.(); return cloud.api.prepare(items); },
    async commit(id) { calls.commit += 1; fail.commit?.(); return cloud.api.commit(id); },
    async blobUrl(id) { calls.url += 1; fail.url?.(); return cloud.server.getBlob(id) ? `memory:${id}` : null; },
  };
  const net = { kind: 'wifi' as Network };
  let ctl = new AbortController();
  const sync = () => runSyncV2({ api: cloud.api, bindings: bound.syncBindings, keys, deviceId, now: () => clock.t, get: () => v2, set: (s) => { v2 = s; } });
  const push = { run: sync as () => Promise<unknown> };
  const phone = {
    disk, calls, fail, net, push, useJournal, useProfile, queue: useMediaQueue,
    get v2() { return v2; },
    set v2(s) { v2 = s; },
    sync,
    scan() { v2 = core.scanV2(v2, bound.syncBindings, clock.t); },
    on(value = true) { if (!value) ctl.abort(); else ctl = new AbortController(); useMediaQueue.getState().setEnabled(value); },
    media: () => media.runMedia({
      api, bindings: bound.syncBindings, keys, device: disk.device, network: async () => net.kind, signal: ctl.signal, now: () => clock.t,
      queue: { get: useMediaQueue.getState, set: (p) => useMediaQueue.setState(p) },
      v2: { get: () => v2, set: (s) => { v2 = s; } }, syncRecords: () => push.run(),
    }),
    entry: (id: string) => useJournal.getState().entries.find((e) => e.id === id),
    doc: (id: string) => useProfile.getState().photos.find((p) => p.id === id),
    photo(id: string, data = bytes(1000)) { tick(); disk.write({ kind: 'photo', id }, data); useJournal.getState().add({ id, rideKey: 1, at: clock.t, kind: 'photo', text: 'view', width: 4, height: 3 }); phone.scan(); },
    voice(id: string, data = bytes(500, 7)) { tick(); disk.write({ kind: 'voice', id }, data); useJournal.getState().add({ id, rideKey: 1, at: clock.t, kind: 'voice', durationSec: 3 }); phone.scan(); },
    paper(id: string, data = bytes(700, 3)) { tick(); disk.write({ kind: 'doc', id }, data); useProfile.getState().addPhoto({ id, docKind: 'licence', width: 4, height: 3, addedAt: clock.t }); phone.scan(); },
    caption(id: string, text: string) { tick(); useJournal.getState().patch(id, { text }); phone.scan(); },
    remove(id: string) { tick(); useJournal.getState().remove(id); phone.scan(); },
    /** A round of records, then the files, as the app does. */
    async round() { tick(); await sync(); await phone.media(); },
  };
  return phone;
}
type Phone = Awaited<ReturnType<typeof createPhone>>;

async function world() {
  const cloud = createCloud(clock);
  cloud.keyring(KEY);
  const a = await createPhone('phone-aaaaaaaa', cloud);
  const b = await createPhone('phone-bbbbbbbb', cloud);
  await a.sync(); await b.sync();
  a.on(); b.on();
  return { cloud, a, b };
}
const settle = async (...phones: Phone[]) => { for (let i = 0; i < 3; i++) for (const p of phones) await p.round(); };
const photo = (id: string): MediaRef => ({ kind: 'photo', id });
const mediaUsed = (cloud: Cloud) => cloud.server.usage().bytes.media;
const seqs = (cloud: Cloud) => cloud.server.items().map((r) => r.seq).join();
const record = (cloud: Cloud, a: Phone, id: string) => cloud.server.items().find((r) => r.id === a.v2.baseline[`journal_entry:${id}`]?.opaqueId);

describe('photo sync', () => {
  it('is off until switched on: nothing is named, asked for or sent', async () => {
    const { cloud, a } = await world();
    a.queue.getState().reset();
    expect(a.queue.getState()).toMatchObject({ enabled: false, wifiOnly: true });
    a.photo('p1'); a.paper('d1');
    await settle(a);
    expect(a.calls).toEqual({ prepare: 0, commit: 0, url: 0 });
    expect([a.entry('p1')!.mediaBlob, a.doc('d1')!.mediaBlob, mediaUsed(cloud)]).toEqual([undefined, undefined, 0]);
  });

  it('takes photos, voice notes and document photos to a second phone, sending each only after its record', async () => {
    const { cloud, a, b } = await world();
    a.photo('p1'); a.voice('v1'); a.paper('d1');
    const before = new Map([...a.disk.files].map(([k, f]) => [k, f]));
    let uploads = 0;
    a.disk.hooks.put = (url) => {
      uploads += 1;
      expect(cloud.server.items().some((r) => r.blobs.includes(url.slice('memory:'.length)))).toBe(true);
    };
    await settle(a, b);
    expect(uploads).toBe(3);
    for (const ref of [photo('p1'), { kind: 'voice', id: 'v1' }, { kind: 'doc', id: 'd1' }] as MediaRef[]) expect(b.disk.data(ref)).toEqual(a.disk.data(ref));
    // Originals are the same objects, and nothing readable or temporary is left.
    expect(new Map(a.disk.files)).toEqual(before);
    expect([a.disk.temps.size, b.disk.temps.size]).toEqual([0, 0]);
    // The server holds ciphertext: not the first bytes of any file.
    const stored = cloud.server.getBlob(a.entry('p1')!.mediaBlob!)!;
    expect(Buffer.from(stored).includes(Buffer.from(bytes(64)))).toBe(false);
    // Converged: more rounds ask for nothing and change nothing.
    const was = seqs(cloud), asked = { ...a.calls }, askedB = { ...b.calls };
    await settle(a, b);
    expect([seqs(cloud), a.calls, b.calls]).toEqual([was, asked, askedB]);
    expect([a.v2.dirty, b.v2.dirty]).toEqual([{}, {}]);
    expect(a.queue.getState().status).toMatchObject({ send: 0, fetch: 0, tooLarge: 0, sent: 3 });
  });

  it('a phone with the switch off gets the records and no files, until it is switched on', async () => {
    const { a, b } = await world();
    b.on(false);
    a.photo('p1');
    await settle(a, b);
    expect(b.entry('p1')!.mediaBlob).toBeDefined();
    expect([b.disk.files.size, b.calls.url]).toEqual([0, 0]);
    b.on();
    await b.round();
    expect(b.disk.data(photo('p1'))).toEqual(a.disk.data(photo('p1')));
  });

  it('sends a smaller copy of a large photo and keeps the original', async () => {
    const { a, b } = await world();
    const big = bytes(LARGE * 3);
    a.photo('p1', big);
    await settle(a, b);
    expect(a.disk.data(photo('p1'))).toEqual(big);
    expect(b.disk.data(photo('p1'))).toEqual(big.slice(0, big.length / 2));
    expect(a.disk.temps.size).toBe(0);
    // Never more than a chunk or so asked for at once.
    expect(Math.max(...a.disk.sizes, ...b.disk.sizes)).toBeLessThanOrEqual(64 * 1024 + 40);
    await settle(a, b);
    expect(b.disk.data(photo('p1'))).toHaveLength(big.length / 2);
  });

  it('a changed film look replaces the fetched copy, and the old cloud file is released', async () => {
    const { cloud, a, b } = await world();
    a.photo('p1');
    await settle(a, b);
    const old = a.entry('p1')!.mediaBlob!;
    tick(); a.disk.write(photo('p1'), bytes(1200, 9)); a.useJournal.getState().patch('p1', { look: { id: 'mono' } as never }); a.scan();
    await settle(a, b);
    expect(a.entry('p1')!.mediaBlob).not.toBe(old);
    expect(b.disk.data(photo('p1'))).toEqual(bytes(1200, 9));
    cloud.purgeAfter(2);
    expect(cloud.server.getBlob(old)).toBeNull();
    expect(cloud.server.getBlob(a.entry('p1')!.mediaBlob!)).not.toBeNull();
  });

  it('never overwrites a file made on this phone, and two phones with different files settle', async () => {
    const { cloud, a, b } = await world();
    a.photo('p1', bytes(1000, 1));
    // The same entry restored from a backup, with other bytes.
    b.disk.write(photo('p1'), bytes(1000, 2));
    await settle(a, b);
    expect([a.disk.data(photo('p1')), b.disk.data(photo('p1'))]).toEqual([bytes(1000, 1), bytes(1000, 2)]);
    const was = seqs(cloud), blob = a.entry('p1')!.mediaBlob;
    tick(LATER);
    await settle(a, b, a, b);
    expect([seqs(cloud), b.entry('p1')!.mediaBlob]).toEqual([was, blob]);
    // A change made here afterwards is the newer one, and still does not touch the other phone's own file.
    tick(); b.disk.write(photo('p1'), bytes(1100, 4));
    await settle(b, a, b);
    expect(a.disk.data(photo('p1'))).toEqual(bytes(1000, 1));
    expect(a.entry('p1')!.mediaBlob).toBe(b.entry('p1')!.mediaBlob);
    expect(b.entry('p1')!.mediaBlob).not.toBe(blob);
  });

  it('deleting an entry releases its cloud file through the record, and deletes no file on another phone', async () => {
    const { cloud, a, b } = await world();
    a.photo('p1');
    await settle(a, b);
    const blob = a.entry('p1')!.mediaBlob!;
    m.removed.length = 0;
    a.remove('p1');
    expect(m.removed).toEqual(['p1']);
    await settle(a, b);
    expect(b.entry('p1')).toBeUndefined();
    expect(b.disk.data(photo('p1'))).toBeDefined();
    expect(m.removed).toEqual(['p1']);
    expect(cloud.server.getBlob(blob)).not.toBeNull(); // kept with the deleted record for 30 days
    cloud.purgeAfter(SYNC_V2_LIMITS.tombstoneDays + 1);
    expect(mediaUsed(cloud)).toBe(0);
    expect(a.queue.getState().items).toEqual({});
  });

  it('a delete made elsewhere beats the naming of a file', async () => {
    const { a, b } = await world();
    a.photo('p1');
    await a.sync(); await b.sync();
    // B deletes while A is writing the name: A's push meets the delete.
    const sync = a.sync;
    a.push.run = async () => { a.push.run = sync; b.remove('p1'); await b.sync(); await sync(); };
    await a.media();
    await settle(a, b);
    expect([a.entry('p1'), b.entry('p1')]).toEqual([undefined, undefined]);
    expect(a.disk.data(photo('p1'))).toBeDefined();
  });

  it('naming a file does not undo an edit made elsewhere before it', async () => {
    const { a, b } = await world();
    a.photo('p1');
    await a.sync(); await b.sync();
    b.on(false);
    b.caption('p1', 'from B');
    const sync = a.sync;
    a.push.run = async () => { a.push.run = sync; await b.sync(); await sync(); };
    await a.media();
    await settle(a, b);
    expect([a.entry('p1')!.text, b.entry('p1')!.text]).toEqual(['from B', 'from B']);
    expect(a.entry('p1')!.mediaBlob).toBeDefined();
    expect(b.entry('p1')!.mediaBlob).toBe(a.entry('p1')!.mediaBlob);
  });

  it('an edit made before the naming is not lost when the naming reaches the server first', async () => {
    const { a, b } = await world();
    a.photo('p1');
    await a.sync(); await b.sync();
    b.on(false);
    b.caption('p1', 'typed offline');
    tick();
    await a.media();
    await settle(b, a);
    expect([a.entry('p1')!.text, b.entry('p1')!.text]).toEqual(['typed offline', 'typed offline']);
    expect(b.entry('p1')!.mediaBlob).toBe(a.entry('p1')!.mediaBlob);
  });

  it('an edit that wins a conflict keeps the file name it did not know', async () => {
    const { cloud, a, b } = await world();
    a.photo('p1');
    await a.sync(); await b.sync();
    b.on(false);
    await a.media();
    b.caption('p1', 'later words');
    await b.sync();
    expect(b.entry('p1')!.mediaBlob).toBe(a.entry('p1')!.mediaBlob);
    expect(record(cloud, b, 'p1')!.blobs).toEqual([a.entry('p1')!.mediaBlob]);
    expect(b.entry('p1')!.text).toBe('later words');
  });

  it('waits and fetches again while the other phone is still sending', async () => {
    const { a, b } = await world();
    a.photo('p1');
    a.disk.hooks.put = () => { throw new Error('dropped'); };
    await a.round();
    await b.round();
    expect([b.disk.files.size, b.calls.url]).toEqual([0, 1]);
    await b.media();
    expect(b.calls.url).toBe(1); // backing off
    a.disk.hooks.put = undefined;
    tick(LATER);
    await settle(a, b);
    expect(b.disk.data(photo('p1'))).toEqual(a.disk.data(photo('p1')));
  });

  it('does not take a damaged cloud file', async () => {
    const { a, b } = await world();
    a.photo('p1');
    await a.round();
    const get = b.disk.device.get;
    b.disk.device.get = async (url, uri, s) => { await get(url, uri, s); b.disk.temps.get(uri)![40]! ^= 1; };
    await b.round();
    expect([b.disk.files.size, b.disk.temps.size]).toEqual([0, 0]);
    b.disk.device.get = get;
    tick(LATER);
    await b.round();
    expect(b.disk.data(photo('p1'))).toBeDefined();
  });

  it('gives no file back to an entry deleted while it was on its way', async () => {
    const { a, b } = await world();
    a.photo('p1');
    await a.round(); await b.sync();
    b.disk.hooks.get = () => { b.remove('p1'); };
    await b.media();
    expect([b.disk.files.size, b.disk.temps.size]).toEqual([0, 0]);
  });

  it('does not write over a file that appeared while the download ran', async () => {
    const { a, b } = await world();
    a.photo('p1');
    await a.round(); await b.sync();
    b.disk.hooks.get = () => { b.disk.write(photo('p1'), bytes(10, 5)); };
    await b.media();
    expect(b.disk.data(photo('p1'))).toEqual(bytes(10, 5));
  });

  it('stops at once when switched off, leaves what was sent, and carries on when switched on again', async () => {
    const { cloud, a } = await world();
    a.photo('p1', bytes(900, 1)); a.photo('p2', bytes(900, 2)); a.photo('p3', bytes(900, 3));
    let n = 0;
    a.disk.hooks.put = () => { if (++n === 2) a.on(false); };
    await a.round();
    expect(n).toBe(2);
    const used = mediaUsed(cloud);
    await settle(a);
    expect([n, mediaUsed(cloud)]).toEqual([2, used]);
    expect(a.disk.temps.size).toBe(0);
    a.disk.hooks.put = undefined;
    a.on();
    await settle(a);
    for (const id of ['p1', 'p2', 'p3']) expect(cloud.server.getBlob(a.entry(id)!.mediaBlob!)).not.toBeNull();
  });

  it('moves nothing off Wi-Fi while "only on Wi-Fi" is set', async () => {
    const { a } = await world();
    a.photo('p1');
    for (const [kind, waiting] of [['other', 'wifi'], ['none', 'offline'], ['unknown', 'no_network_info']] as const) {
      a.net.kind = kind;
      await a.round();
      expect([a.queue.getState().waiting, a.calls.prepare, a.queue.getState().status.send]).toEqual([waiting, 0, 1]);
    }
    a.net.kind = 'other';
    a.queue.getState().setWifiOnly(false);
    await a.round();
    expect([a.queue.getState().waiting, a.calls.commit]).toEqual([null, 1]);
  });

  it('says the cloud is full without naming the file or asking again and again', async () => {
    const { cloud, a } = await world();
    // The rest of the 100 MB is taken.
    const items = Array.from({ length: 13 }, (_, i) => ({ id: `${'B'.repeat(24)}${String(10 + i)}`, class: 'media' as const, bytes: i < 12 ? SYNC_V2_LIMITS.maxBlobBytes : SYNC_V2_LIMITS.blobQuotaBytes.media - 12 * SYNC_V2_LIMITS.maxBlobBytes }));
    expect(cloud.server.prepareBlobs({ items })).toMatchObject({ ok: true });
    a.photo('p1');
    await settle(a);
    expect([a.entry('p1')!.mediaBlob, a.calls.prepare]).toEqual([undefined, 1]);
    expect(a.queue.getState().fullUntil).toBeGreaterThan(clock.t);
    expect(a.queue.getState().items['journal_entry:p1']!.problem).toBe('quota');
    a.photo('p2', bytes(900, 2));
    await settle(a);
    expect(a.calls.prepare).toBe(1);
    cloud.purgeAfter(2); // the unfinished reservations go
    a.queue.getState().retry();
    await settle(a);
    expect(a.calls.commit).toBe(2);
    expect(a.queue.getState().fullUntil).toBe(0);
  });

  it('keeps a file too large to sync and does not try it again until it changes', async () => {
    const { a } = await world();
    a.voice('v1', new Uint8Array(SYNC_V2_LIMITS.maxBlobBytes + 1));
    await settle(a);
    expect([a.queue.getState().status.tooLarge, a.calls.prepare, a.entry('v1')!.mediaBlob]).toEqual([1, 0, undefined]);
    a.disk.write({ kind: 'voice', id: 'v1' }, bytes(100));
    await settle(a);
    expect([a.queue.getState().status.tooLarge, a.calls.commit]).toEqual([0, 1]);
  });

  it('ignores a record whose id could leave the media folder', async () => {
    const { a, b } = await world();
    a.photo('../x');
    await settle(a, b);
    expect([a.calls.prepare, b.calls.url]).toEqual([0, 0]);
  });

  it('sends a file again when the cloud has lost it', async () => {
    const { cloud, a } = await world();
    a.photo('p1');
    await settle(a);
    const blob = a.entry('p1')!.mediaBlob!;
    cloud.server.erase();
    cloud.keyring(KEY);
    tick(8 * 86_400_000);
    await a.media(); await a.media();
    expect(cloud.server.getBlob(blob)).not.toBeNull();
  });

  it('goes off when the cloud copy is another one, and sends everything again once switched on', async () => {
    const { a } = await world();
    a.photo('p1');
    await settle(a);
    a.queue.setState({ keyId: 'f'.repeat(32), allowed: 'f'.repeat(32) });
    const asked = a.calls.prepare;
    await a.media();
    expect([a.queue.getState().enabled, a.calls.prepare]).toEqual([false, asked]);
    a.on();
    await a.media();
    expect(a.queue.getState().keyId).toBe(KEY.keyId);
    expect(a.queue.getState().items['journal_entry:p1']).toMatchObject({ done: true });
  });

  it('sends a long journal over several runs, and stops naming when the records cannot go', async () => {
    const { a } = await world();
    for (let i = 0; i < MEDIA_BATCH * MAX_BATCHES + 5; i++) a.photo(`p${i}`, bytes(100, i));
    await a.sync();
    a.push.run = async () => {};
    await a.media();
    expect([a.calls.prepare, a.calls.commit]).toEqual([1, 0]);
    a.push.run = a.sync;
    await a.round();
    expect(a.calls.commit).toBeLessThanOrEqual(MEDIA_BATCH * MAX_BATCHES);
    await settle(a);
    expect(a.calls.commit).toBe(MEDIA_BATCH * MAX_BATCHES + 5);
  });

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`converges with failures and kills at every step (seed ${seed})`, async () => {
      const { cloud, a, b } = await world();
      const random = rng(seed).next;
      const chance = (p: number) => random() < p;
      const boom = (p: number) => () => { if (chance(p)) throw new Error('boom'); };
      for (const p of [a, b]) {
        Object.assign(p.fail, { prepare: boom(0.15), commit: boom(0.2), url: boom(0.15) });
        p.disk.hooks.put = boom(0.2); p.disk.hooks.get = boom(0.2);
        const sync = p.sync;
        p.push.run = async () => { if (chance(0.15)) throw new Error('killed'); await sync(); };
      }
      const made = new Map<string, Uint8Array>();
      const deleted = new Set<string>();
      for (let step = 0; step < 60; step++) {
        const p = chance(0.5) ? a : b;
        const roll = random();
        if (roll < 0.2 && made.size < 12) { const id = `p${step}`; const data = bytes(300 + step, step); made.set(id, data); p.photo(id, data); }
        else if (roll < 0.27) { const ids = [...made.keys()].filter((i) => p.entry(i)); if (ids.length) { const id = ids[Math.floor(random() * ids.length)]!; deleted.add(id); p.remove(id); } }
        else if (roll < 0.35) { const ids = [...made.keys()].filter((i) => p.entry(i)); if (ids.length) p.caption(ids[0]!, `c${step}`); }
        else { tick(chance(0.2) ? LATER : 1000); await p.sync(); await p.media().catch(() => undefined); }
      }
      for (const p of [a, b]) { Object.assign(p.fail, { prepare: undefined, commit: undefined, url: undefined }); p.disk.hooks = Object.assign(p.disk.hooks, { put: undefined, get: undefined }); p.push.run = p.sync; }
      for (let i = 0; i < 4; i++) { tick(LATER); await settle(a, b); }
      const kept = [...made.keys()].filter((i) => a.entry(i));
      expect(kept.sort()).toEqual([...made.keys()].filter((i) => b.entry(i)).sort());
      for (const id of made.keys()) if (!deleted.has(id)) expect(kept).toContain(id);
      for (const id of kept) {
        expect(b.entry(id)).toEqual(a.entry(id));
        expect([a.disk.data(photo(id)), b.disk.data(photo(id))]).toEqual([made.get(id), made.get(id)]);
        expect(cloud.server.getBlob(a.entry(id)!.mediaBlob!)).not.toBeNull();
      }
      expect([a.v2.dirty, b.v2.dirty, a.disk.temps.size, b.disk.temps.size]).toEqual([{}, {}, 0, 0]);
    });
  }
});
