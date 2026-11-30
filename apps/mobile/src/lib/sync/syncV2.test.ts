import { describe, expect, it } from 'vitest';
import { forkId, stableStringify } from '@moto-trails/domain';
import { rng } from '../../../../../packages/domain/src/sync/testRandom';
import { deriveSyncKeys, opaqueId, sealRecord } from '@/lib/syncCrypto';
import { APPLY_CHUNK, QUOTA_RETRY_MS, SyncKeyRejected, SyncLimited, type SyncV2Api } from './runSyncV2';
import { hashOf } from './syncCore';
import { heldKeys, initialV2, scanV2 } from './syncCoreV2';
import { KINDS, createCloud, createPhone, points, testKey, type Cloud, type Kind, type Phone } from './testFakes';
import { encodeTrack } from './trackCodec';

const KEY = testKey(1);
const keys = deriveSyncKeys(KEY);

function world(n = 2, opts: Parameters<typeof createCloud>[1] = {}) {
  const clock = { t: 1_000_000 };
  const cloud = createCloud(clock, opts);
  cloud.keyring(KEY);
  const phones = Array.from({ length: n }, (_, i) => { const p = createPhone(`phone-${'abcde'[i]!.repeat(8)}`, clock); p.unlock(KEY); return p; });
  return { clock, cloud, phones, a: phones[0]!, b: phones[1]! };
}
const sync = (p: Phone, cloud: Cloud) => p.sync(cloud.api);
const all = async (cloud: Cloud, ...phones: Phone[]) => { for (const p of phones) await sync(p, cloud); };
const names = (p: Phone) => p.rows('ride').map((r) => String(r.data.name)).sort();
const deletedOnServer = (cloud: Cloud) => cloud.server.items().filter((r) => r.deleted).length;

describe('two phones', () => {
  it('a ride with its points reaches the second phone; the server sees only ciphertext', async () => {
    const { cloud, a, b } = world();
    // Waypoints travel inside the record, with the trip place and leg they mark.
    const waypoints = [{ name: 'Dhaba', lat: 13, lng: 77.6, kind: 'food', stopId: 's1', leg: 'arrived' }];
    a.edit('ride', 'r1', { name: 'Ghat run', distanceKm: 42, waypoints }, points(50));
    await all(cloud, a, b);
    expect(b.row('ride', 'r1')!.data).toEqual({ name: 'Ghat run', distanceKm: 42, waypoints });
    expect(b.row('ride', 'r1')!.points).toHaveLength(50);
    expect(JSON.stringify(cloud.server.items())).not.toContain('Ghat');
    expect(cloud.server.items()[0]!.blobs).toHaveLength(1);
    b.edit('ride', 'r1', { name: 'Ghat run (best)', distanceKm: 42, waypoints });
    await all(cloud, b, a);
    expect(a.row('ride', 'r1')!.data.name).toBe('Ghat run (best)');
    expect(a.row('ride', 'r1')!.points).toHaveLength(50);
  });

  it('trip lines travel as a file and come back inside the trip', async () => {
    const { cloud, a, b } = world();
    const trip = { title: 'Coast', days: [{ id: 'd1', stops: [{ id: 's1', name: 'Start', line: [[1, 2], [3, 4]] }] }] };
    a.edit('trip', 't1', trip);
    await all(cloud, a, b);
    expect(b.row('trip', 't1')!.data).toEqual(trip);
    expect(cloud.live(keys)[0]!.data).not.toEqual(trip);
    expect(b.state.v2!.dirty).toEqual({});
  });

  it('syncing again pushes and writes nothing', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'One' }, points(5)); a.edit('todo', 't1', { title: 'Chain' });
    await all(cloud, a, b);
    const seqs = JSON.stringify(cloud.server.items().map((r) => r.seq));
    const writes = b.stores.ride.writes() + b.stores.todo.writes();
    await all(cloud, a, b, a, b);
    expect(JSON.stringify(cloud.server.items().map((r) => r.seq))).toBe(seqs);
    expect(b.stores.ride.writes() + b.stores.todo.writes()).toBe(writes);
  });

  it('a delete reaches the other phone', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'One' }, points(5));
    await all(cloud, a, b);
    a.remove('ride', 'r1');
    await all(cloud, a, b, a);
    expect(a.rows('ride').length + b.rows('ride').length).toBe(0);
  });

  it('an edit beats a delete made elsewhere', async () => {
    const { cloud, a, b } = world();
    a.edit('todo', 't1', { title: 'one' });
    await all(cloud, a, b);
    a.remove('todo', 't1'); b.edit('todo', 't1', { title: 'kept' });
    await all(cloud, a, b, a);
    expect(a.row('todo', 't1')!.data.title).toBe('kept');
    expect(b.row('todo', 't1')!.data.title).toBe('kept');
  });

  it('the later of two edits wins', async () => {
    const { cloud, clock, a, b } = world();
    a.edit('todo', 't1', { title: 'one' });
    await all(cloud, a, b);
    a.edit('todo', 't1', { title: 'older' }); clock.t += 5000; b.edit('todo', 't1', { title: 'newer' });
    await all(cloud, b, a, b);
    expect([a.row('todo', 't1')!.data.title, b.row('todo', 't1')!.data.title]).toEqual(['newer', 'newer']);
  });

  it('a ride edited on both phones is kept twice, each with its points', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'Ride' }, points(10));
    await all(cloud, a, b);
    a.edit('ride', 'r1', { name: 'Ride (A)' }); b.edit('ride', 'r1', { name: 'Ride (B)' });
    await all(cloud, a, b, a, b);
    for (const p of [a, b]) {
      expect(names(p)).toEqual(['Ride (A)', 'Ride (B) (other phone)']);
      for (const r of p.rows('ride')) expect(r.points).toHaveLength(10);
    }
  });

  it('a second copy never overwrites a different ride already under its id', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'Ride' }, points(10));
    await all(cloud, a, b);
    const taken = forkId('r1', b.deviceId);
    b.edit('ride', taken, { name: 'Do not touch' }, points(3));
    await all(cloud, b, a);
    a.edit('ride', 'r1', { name: 'Ride (A)' }); b.edit('ride', 'r1', { name: 'Ride (B)' });
    await all(cloud, a, b, a, b);
    expect(b.row('ride', taken)!.data.name).toBe('Do not touch');
    expect(names(a)).toEqual(['Do not touch', 'Ride (A)', 'Ride (B) (other phone)']);
    expect(names(b)).toEqual(names(a));
  });

  it('a lost answer does not fork a ride or undo a later delete', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'One' }, points(5));
    const lossy: SyncV2Api = { ...cloud.api, sync: async (q) => { const r = await cloud.api.sync(q); if (q.push.length) throw new Error('lost'); return r; } };
    await expect(a.sync({ ...cloud.api, ...lossy })).rejects.toThrow('lost');
    a.edit('ride', 'r1', { name: 'Two' });
    await all(cloud, a, b);
    expect(names(b)).toEqual(['Two']);
    a.edit('ride', 'r1', { name: 'Three' });
    await expect(a.sync({ ...cloud.api, ...lossy })).rejects.toThrow('lost');
    a.remove('ride', 'r1');
    await all(cloud, a, b);
    expect(a.rows('ride').length + b.rows('ride').length).toBe(0);
  });

  it('an edit made while the push is on its way goes up next', async () => {
    const { cloud, a, b } = world();
    a.edit('todo', 't1', { title: 'one' });
    let once = true;
    await a.sync({ ...cloud.api, sync: async (q) => { const r = await cloud.api.sync(q); if (once && q.push.length) { once = false; a.edit('todo', 't1', { title: 'two' }); } return r; } });
    await all(cloud, a, b);
    expect(b.row('todo', 't1')!.data.title).toBe('two');
  });
});

describe('never losing data', () => {
  const filled = async (n = 8) => {
    const w = world();
    for (let i = 0; i < n; i++) w.a.edit('ride', `r${i}`, { name: `Ride ${i}` }, points(4, i));
    await all(w.cloud, w.a, w.b);
    return w;
  };

  it('does nothing while any store is unread', async () => {
    const { cloud, b } = await filled();
    b.stores.ride.hydrated = false;
    b.stores.ride.setState({ rows: [] });
    const before = b.state.v2;
    await sync(b, cloud);
    expect(b.state.v2).toBe(before);
    expect(deletedOnServer(cloud)).toBe(0);
  });

  it('brings back rides a phone lost, and tells the server of no delete', async () => {
    const { cloud, b } = await filled();
    b.stores.ride.setState({ rows: [] });
    await sync(b, cloud);
    expect(b.rows('ride')).toHaveLength(8);
    expect(b.row('ride', 'r3')!.points).toHaveLength(4);
    expect(deletedOnServer(cloud)).toBe(0);
  });

  it('holds back a store that lists nothing, even a small one, and a lost one-record collection', async () => {
    const { cloud, a, b } = world();
    a.edit('contact', 'c1', { name: 'Ma' }); a.edit('contact', 'c2', { name: 'Pa' }); a.edit('medical', 'medical', { blood: 'O+' });
    await all(cloud, a, b);
    b.stores.contact.setState({ rows: [] }); b.stores.medical.setState({ rows: [] });
    await sync(b, cloud);
    expect(deletedOnServer(cloud)).toBe(0);
    expect(b.rows('contact')).toHaveLength(2);
    expect(b.row('medical', 'medical')!.data).toEqual({ blood: 'O+' });
  });

  it('still sends one ordinary delete', () => {
    expect(heldKeys(['ride:r3'], Array.from({ length: 8 }, (_, i) => `ride:r${i}`), new Set())).toEqual(new Set());
  });

  it('never sends an empty record', () => {
    const { a } = world();
    a.stores.ride.setState({ rows: [{ id: 'r1', data: {} }] });
    const joined = { ...initialV2(KEY.userId, KEY.keyId), joined: true };
    expect(scanV2(joined, a.bindings, 1).dirty).toEqual({});
  });

  it('keeps the first time a change was seen for an item with no edit time', () => {
    const { a } = world();
    a.stores.trip.setState({ rows: [{ id: 't1', data: { title: 'x' } }] });
    const first = scanV2(initialV2(KEY.userId, KEY.keyId), a.bindings, 10);
    expect(scanV2(first, a.bindings, 99).dirty['trip:t1']).toMatchObject({ updatedAt: 10 });
  });

  it('a reset cloud copy changes nothing until unlocked, then takes everything again', async () => {
    const { cloud, a, b } = await filled();
    cloud.server.erase();
    const next = testKey(2);
    cloud.keyring(next);
    await expect(sync(b, cloud)).rejects.toBeInstanceOf(SyncKeyRejected);
    expect(b.state.v2!.problem).toBe('key_changed');
    expect(b.rows('ride')).toHaveLength(8);
    a.unlock(next); b.unlock(next);
    await all(cloud, a, b);
    expect(b.rows('ride')).toHaveLength(8);
    expect(cloud.live(deriveSyncKeys(next))).toHaveLength(8);
  });

  // Bug found by the fuzz (seed 243): the manifest names no key, so a resync read a new cloud copy's list and removed everything here.
  it.each(['before', 'during'] as const)('a cloud copy replaced %s a resync removes nothing', async (when) => {
    const { cloud, a, b } = await filled(3);
    const replace = () => { const next = testKey(2); cloud.server.erase(); cloud.keyring(next); a.unlock(next); a.edit('todo', 't1', { title: 'new copy' }); return sync(a, cloud); };
    b.set({ v2: { ...b.state.v2!, resyncDue: true } });
    if (when === 'before') await replace();
    await expect(b.sync({ ...cloud.api, manifest: async (after) => { if (when === 'during') await replace(); return cloud.api.manifest(after); } })).rejects.toBeInstanceOf(SyncKeyRejected);
    expect(b.rows('ride')).toHaveLength(3);
  });

  it('a removed cloud copy changes nothing', async () => {
    const { cloud, b } = await filled();
    cloud.server.erase();
    await expect(sync(b, cloud)).rejects.toMatchObject({ code: 'no_keyring' });
    expect(b.rows('ride')).toHaveLength(8);
  });

  it('a server that forgot its records deletes nothing', async () => {
    const { cloud, clock, b } = await filled(3);
    // Same key, no records, and "deletes were purged": what a half-restored database could look like.
    const empty = createCloud(clock); empty.keyring(KEY);
    let asked = false;
    await b.sync({ ...empty.api, sync: async (q) => { if (!asked) { asked = true; return { results: [], changes: [], cursor: q.since, more: false, resync: true }; } return empty.api.sync(q); } });
    expect(b.rows('ride')).toHaveLength(3);
    expect(b.state.v2!.held).toBe(3);
    expect(cloud.server.items()).toHaveLength(3);
  });

  it('after a purge, removes what was deleted elsewhere and keeps what was edited here', async () => {
    const { cloud, a, b } = await filled();
    a.remove('ride', 'r1'); a.remove('ride', 'r2');
    await sync(a, cloud);
    b.edit('ride', 'r2', { name: 'Edited offline' });
    cloud.purgeAfter(31);
    await all(cloud, b, a);
    expect(b.rows('ride').map((r) => r.id).sort()).toEqual(['r0', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']);
    expect(a.row('ride', 'r2')!.data.name).toBe('Edited offline');
    expect(a.row('ride', 'r2')!.points).toHaveLength(4);
  });

  it('a resync that would remove most of a collection keeps it, and an edit sends it again', async () => {
    const { cloud, a, b } = await filled();
    for (let i = 0; i < 4; i++) a.remove('ride', `r${i}`);
    await sync(a, cloud);
    for (let i = 4; i < 6; i++) a.remove('ride', `r${i}`);
    await sync(a, cloud);
    cloud.purgeAfter(31);
    await sync(b, cloud);
    expect(b.rows('ride')).toHaveLength(8);
    expect(b.state.v2!.held).toBe(6);
    await sync(b, cloud);
    expect(b.rows('ride')).toHaveLength(8);
    b.edit('ride', 'r0', { name: 'Back' });
    await all(cloud, b, a);
    expect(a.row('ride', 'r0')!.data.name).toBe('Back');
  });

  it('does not apply or overwrite a record it cannot open', async () => {
    const { cloud, a, b } = world();
    a.edit('todo', 't1', { title: 'mine' });
    await all(cloud, a, b);
    const wrong = await sealRecord(deriveSyncKeys({ ...testKey(9), keyId: KEY.keyId, userId: KEY.userId }), 'todo', { localId: 't1', v: 1, updatedAt: 9e9, data: { title: 'forged' } });
    const head = cloud.server.items()[0]!;
    cloud.server.sync({ deviceId: 'phone-evil0000', keyId: KEY.keyId, since: 0, push: [{ c: 'todo', id: opaqueId(keys, 'todo', 't1'), v: 1, baseSeq: head.seq, enc: wrong.enc }] });
    await sync(b, cloud);
    expect(b.row('todo', 't1')!.data.title).toBe('mine');
    expect(b.state.v2!.unreadable).toHaveLength(1);
    b.edit('todo', 't1', { title: 'mine, edited' });
    await sync(b, cloud);
    expect(cloud.server.items()[0]!.enc).toBe(wrong.enc);
    expect(b.row('todo', 't1')!.data.title).toBe('mine, edited');
  });

  it('skips and counts an item too large to sync, keeping it', async () => {
    const { cloud, a } = world();
    a.edit('todo', 'big', { title: 'x'.repeat(40_000) }); a.edit('todo', 'ok', { title: 'y' });
    await sync(a, cloud);
    expect(a.state.v2!.skipped).toBe(1);
    expect(a.rows('todo')).toHaveLength(2);
    expect(cloud.server.items()).toHaveLength(1);
  });

  it('holds a record back while its file is over quota', async () => {
    const { cloud, clock, a, b } = world();
    cloud.quota.prepare = true;
    a.edit('ride', 'r1', { name: 'One' }, points(5)); a.edit('todo', 't1', { title: 'x' });
    await sync(a, cloud);
    expect(a.state.v2!.blocked).toBe('quota');
    expect(cloud.server.items().map((r) => r.c)).toEqual(['todo']);
    cloud.quota.prepare = false;
    await sync(a, cloud); // not asked again straight away: every ask counts against the day's allowance
    expect(a.state.v2!.blocked).toBe('quota');
    expect(cloud.server.items()).toHaveLength(1);
    clock.t += QUOTA_RETRY_MS;
    await all(cloud, a, b);
    expect(b.row('ride', 'r1')!.points).toHaveLength(5);
    expect(a.state.v2!.blocked).toBeNull();
  });

  it('keeps the file named when the phone that renames a ride has lost its points', async () => {
    const { cloud, clock, a, b } = world();
    a.edit('ride', 'r1', { name: 'One' }, points(5));
    await all(cloud, a, b);
    b.stores.ride.setState({ rows: [{ id: 'r1', data: { name: 'Renamed' }, updatedAt: ++clock.t }] });
    await sync(b, cloud);
    const c = createPhone('phone-cccccccc', clock); c.unlock(KEY);
    await sync(c, cloud);
    expect(c.row('ride', 'r1')).toMatchObject({ data: { name: 'Renamed' } });
    expect(c.row('ride', 'r1')!.points).toHaveLength(5);
  });

  it('trusts a file name only from inside the record', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'One' }, points(5));
    await sync(a, cloud);
    await b.sync({ ...cloud.api, sync: async (q) => { const r = await cloud.api.sync(q); return { ...r, changes: r.changes.map((c) => (c.deleted ? c : { ...c, blobs: ['0'.repeat(26)] })) }; } });
    expect(b.row('ride', 'r1')!.points).toHaveLength(5);
  });

  it('a file that is not there yet is waited for, without losing its place', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'One' }, points(6)); a.edit('todo', 't1', { title: 'x' });
    await sync(a, cloud);
    const res = await b.sync({ ...cloud.api, getBlob: async () => null });
    expect(res.complete).toBe(false);
    expect(b.rows('ride')).toHaveLength(0);
    expect(b.rows('todo')).toHaveLength(1);
    await sync(b, cloud);
    expect(b.row('ride', 'r1')!.points).toHaveLength(6);
  });

  it('does not download a file this phone already has', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'One' }, points(6));
    await all(cloud, a, b);
    a.edit('ride', 'r1', { name: 'Two' });
    await sync(a, cloud);
    await b.sync({ ...cloud.api, getBlob: async () => { throw new Error('downloaded'); } });
    expect(b.row('ride', 'r1')!.data.name).toBe('Two');
  });

  it('names a track by its contents, whenever it is encoded', async () => {
    const first = encodeTrack(points(4));
    await new Promise((r) => setTimeout(r, 1100));
    expect(encodeTrack(points(4))).toEqual(first);
  });

  it('a newer record is shown but never rewritten by this app', async () => {
    const { cloud, a, b } = world();
    a.edit('todo', 't1', { title: 'old' });
    await all(cloud, a, b);
    const newer = await sealRecord(keys, 'todo', { localId: 't1', v: 2, updatedAt: 9e9, data: { title: 'from a newer app', extra: 1 } });
    cloud.server.sync({ deviceId: 'phone-newer000', keyId: KEY.keyId, since: 0, push: [{ c: 'todo', id: newer.id, v: 2, baseSeq: cloud.server.items()[0]!.seq, enc: newer.enc }] });
    b.edit('todo', 't1', { title: 'local edit' });
    await all(cloud, b, b);
    expect(b.row('todo', 't1')!.data.title).toBe('local edit');
    expect(cloud.server.items()[0]!.enc).toBe(newer.enc);
    await sync(a, cloud);
    expect(a.row('todo', 't1')!.data).toEqual({ title: 'from a newer app', extra: 1 });
    a.edit('todo', 't1', { title: 'rewrite' });
    await sync(a, cloud);
    expect(cloud.server.items()[0]!.enc).toBe(newer.enc);
  });

  it('pulls everything again when the app gains a collection', async () => {
    const { cloud, a, b } = world();
    a.edit('todo', 't1', { title: 'x' }); a.edit('ride', 'r1', { name: 'One' });
    await sync(a, cloud);
    const some = b.bindings.splice(KINDS.indexOf('todo'), 1);
    await sync(b, cloud);
    b.bindings.push(...some);
    await sync(b, cloud);
    expect(b.rows('todo')).toHaveLength(1);
    expect(b.rows('ride')).toHaveLength(1);
  });

  it('carries on taking changes when the day\'s writes are used up, and sends the rest later', async () => {
    const { cloud, a, b } = world();
    b.edit('todo', 't2', { title: 'from b' });
    await sync(b, cloud);
    a.edit('todo', 't1', { title: 'from a' });
    const res = await a.sync({ ...cloud.api, sync: async (q) => { if (q.push.length) throw new SyncLimited('tomorrow'); return cloud.api.sync(q); } });
    expect(res).toEqual({ complete: false, notice: 'tomorrow' });
    expect(a.rows('todo')).toHaveLength(2);
    expect(Object.keys(a.state.v2!.dirty)).toEqual(['todo:t1']);
    await all(cloud, a, b);
    expect(b.rows('todo')).toHaveLength(2);
  });

  it('keeps its place when the hour\'s calls are used up, and resumes', async () => {
    const { cloud, a, b } = world(2, { pullLimit: 10 });
    for (let i = 0; i < 45; i++) a.edit('todo', `t${i}`, { title: `${i}` });
    await sync(a, cloud);
    let calls = 0;
    await expect(b.sync({ ...cloud.api, sync: async (q) => { if (++calls > 2) throw new SyncLimited(); return cloud.api.sync(q); } })).rejects.toBeInstanceOf(SyncLimited);
    expect(b.rows('todo')).toHaveLength(20);
    calls = 0;
    await b.sync({ ...cloud.api, sync: async (q) => { calls += 1; return cloud.api.sync(q); } });
    expect(b.rows('todo')).toHaveLength(45);
    expect(calls).toBeLessThanOrEqual(5);
  });

  it('sends records without files while uploads are rate limited', async () => {
    const { cloud, a } = world();
    a.edit('ride', 'r1', { name: 'One' }, points(5)); a.edit('todo', 't1', { title: 'x' });
    const res = await a.sync({ ...cloud.api, prepare: async () => { throw new SyncLimited('later'); } });
    expect(res.notice).toBe('later');
    expect(cloud.server.items().map((r) => r.c)).toEqual(['todo']);
    await sync(a, cloud);
    expect(cloud.server.items()).toHaveLength(2);
  });

  it('applies a long pull a chunk at a time and resumes a pull cut short', async () => {
    const { cloud, a, b } = world();
    for (let i = 0; i < 60; i++) a.edit('ride', `r${String(i).padStart(2, '0')}`, { name: `Ride ${i}` }, points(3, i));
    await sync(a, cloud);
    let calls = 0;
    await expect(b.sync({ ...cloud.api, getBlob: async (id) => { if (++calls > APPLY_CHUNK) throw new Error('signal lost'); return cloud.api.getBlob(id); } })).rejects.toThrow();
    expect(b.rows('ride')).toHaveLength(APPLY_CHUNK);
    expect(b.stores.ride.writes()).toBe(1);
    let second = 0;
    await b.sync({ ...cloud.api, getBlob: async (id) => { second += 1; return cloud.api.getBlob(id); } });
    expect(second).toBe(60 - APPLY_CHUNK);
    expect(b.rows('ride')).toHaveLength(60);
  });

  it('sends a large first upload in requests the API accepts', async () => {
    const { cloud, a } = world();
    for (let i = 0; i < 450; i++) a.stores.todo.setState({ rows: [...a.rows('todo'), { id: `t${i}`, data: { title: 'x'.repeat(200) + i } }] });
    let biggest = 0;
    const res = await a.sync({ ...cloud.api, sync: async (q) => { biggest = Math.max(biggest, JSON.stringify(q).length); return cloud.api.sync(q); } });
    expect(res.complete).toBe(true);
    expect(biggest).toBeLessThan(64 * 1024);
    expect(cloud.server.items()).toHaveLength(450);
  });
});

describe('removals the rider made, and stores that did not load', () => {
  it('lets the last two contacts and a whole list be cleared', async () => {
    const { cloud, a, b } = world();
    for (const id of ['c1', 'c2']) a.edit('contact', id, { name: id });
    for (let i = 0; i < 6; i++) a.edit('todo', `t${i}`, { title: `${i}` });
    await all(cloud, a, b);
    for (const id of ['c1', 'c2']) a.remove('contact', id);
    for (let i = 0; i < 6; i++) a.remove('todo', `t${i}`);
    await all(cloud, a, b, a);
    for (const p of [a, b]) expect([p.rows('contact').length, p.rows('todo').length, p.state.v2!.held]).toEqual([0, 0, 0]);
    expect(deletedOnServer(cloud)).toBe(8);
  });

  it('holds an emptied store nobody cleared, and touches nothing while it is unread', async () => {
    const { cloud, a, b } = world();
    for (const id of ['c1', 'c2']) a.edit('contact', id, { name: id });
    await all(cloud, a, b);
    // A removal long ago, since undone by an import: its note must not vouch for a later loss.
    a.remove('contact', 'c1'); a.edit('contact', 'c1', { name: 'c1' });
    a.stores.contact.hydrated = false;
    a.stores.contact.setState({ rows: [] });
    await sync(a, cloud);
    expect(deletedOnServer(cloud)).toBe(0);
    a.stores.contact.hydrated = true;
    await all(cloud, a, b, a);
    expect(deletedOnServer(cloud)).toBe(0);
    for (const p of [a, b]) expect(p.rows('contact')).toHaveLength(2);
  });
});

describe('a record deleted and purged while this phone was editing it', () => {
  it('still goes up when the edit is undone before it is sent', async () => {
    const { cloud, a, b } = world();
    for (const id of ['t1', 't2']) a.edit('todo', id, { title: 'one' });
    await all(cloud, a, b);
    a.remove('todo', 't1');
    await sync(a, cloud);
    cloud.purgeAfter(31);
    b.edit('todo', 't1', { title: 'two' });
    // The resync keeps the edited record, and the day's writes are used up before it goes.
    await b.sync({ ...cloud.api, sync: async (q) => { if (q.push.length) throw new SyncLimited(); return cloud.api.sync(q); } });
    b.edit('todo', 't1', { title: 'one' });
    await all(cloud, b, a);
    expect(a.row('todo', 't1')?.data.title).toBe('one');
  });
});

// ---- Several phones, offline gaps, dropped answers, lost stores, purges and key resets, from a seed.
describe('convergence', () => {
  const id = (kind: Kind, key: string) => `${kind}:${key}`;

  async function run(seed: number) {
    const r = rng(seed);
    const clock = { t: 1_000_000 };
    const cloud = createCloud(clock, { manifestPage: 1 + r.int(5), pullLimit: 1 + r.int(40) });
    let key = testKey(1), keyNo = 1;
    cloud.keyring(key);
    const phones = Array.from({ length: 2 + r.int(4) }, (_, i) => createPhone(`phone-${'abcde'[i]!.repeat(8)}`, clock));
    const deleted = new Set<string>();
    for (const p of phones) {
      p.unlock(key);
      // The one thing sync may never do: remove something no rider removed.
      for (const b of p.bindings) {
        const apply = b.apply;
        b.apply = (ops) => { for (const op of ops) if (op.type === 'remove' && !deleted.has(id(b.collection as Kind, op.id))) throw new Error(`seed ${seed}: sync removed ${b.collection}:${op.id}`); apply(ops); };
      }
    }
    let made = 0;
    const act = (p: Phone) => {
      const kind = r.pick(['ride', 'ride', 'todo', 'trip', 'contact', 'medical', 'settings'] as const);
      const rows = p.rows(kind);
      const value = r.pick(['a', 'b', 'c', 'd']);
      if (kind === 'medical') return p.edit(kind, 'medical', { blood: value });
      if (kind === 'settings') return p.edit(kind, 'settings', { fields: { ...(p.row(kind, 'settings')?.data.fields as object), [r.pick(['region.unit', 'region.home'])]: { at: clock.t, v: value } } });
      const choice = rows.length ? r.int(4) : 0;
      if (choice === 0) {
        const n = `${kind[0]}${made++}`;
        return p.edit(kind, n, kind === 'trip' ? { title: value, days: [{ id: 'd', stops: [{ id: 's', ...(r.int(2) ? { line: [r.int(9)] } : {}) }] }] } : { name: value }, kind === 'ride' ? points(2 + r.int(3), made) : undefined);
      }
      const row = r.pick(rows);
      if (choice === 1) { deleted.add(id(kind, row.id)); return p.remove(kind, row.id); }
      return p.edit(kind, row.id, kind === 'trip' ? { ...row.data, title: value } : { ...row.data, name: value });
    };

    const flaky = (p: Phone) => {
      const fail = () => { if (r.int(12) === 0) throw new Error('dropped'); };
      return {
        ...cloud.api,
        prepare: async (items: Parameters<SyncV2Api['prepare']>[0]) => { if (r.int(25) === 0) throw new SyncLimited(); return cloud.api.prepare(items); },
        sync: async (q: Parameters<SyncV2Api['sync']>[0]) => { fail(); if (r.int(25) === 0) throw new SyncLimited(); const res = await cloud.api.sync(q); if (r.int(6) === 0) act(p); fail(); return res; },
        getBlob: async (b: string) => { fail(); return r.int(15) === 0 ? null : cloud.api.getBlob(b); },
        upload: async (u: string, bytes: Uint8Array) => { fail(); await cloud.api.upload(u, bytes); },
        manifest: async (after: number) => {
          fail();
          // The cloud copy is replaced while a phone is reading its list.
          if (r.int(30) === 0) { cloud.server.erase(); key = testKey(++keyNo); cloud.keyring(key); const other = r.pick(phones); if (other !== p) { other.unlock(key); act(other); await other.sync(cloud.api); } }
          return cloud.api.manifest(after);
        },
      };
    };

    for (let step = 0; step < 90; step++) {
      const p = r.pick(phones);
      const what = r.int(40);
      if (what < 20) act(p);
      else if (what < 36) await p.sync(flaky(p)).catch((e: unknown) => { if (!(e instanceof SyncKeyRejected || e instanceof SyncLimited || (e instanceof Error && e.message === 'dropped'))) throw e; });
      else if (what === 36) cloud.purgeAfter(31);
      else if (what === 37) {
        // A store fails to load. Only where the loss is plain to see (two or more synced items): one missing item is a delete.
        const kind = r.pick(['ride', 'todo', 'trip', 'contact'] as const);
        const synced = Object.entries(p.state.v2!.baseline).filter(([k, b]) => k.startsWith(`${kind}:`) && b.seq > 0 && !b.gone);
        if (p.state.v2!.joined && synced.length >= 2) { p.stores[kind].setState({ rows: [] }); p.scan(); }
      } else if (what === 38 && r.int(3) === 0) {
        cloud.server.erase(); key = testKey(++keyNo); cloud.keyring(key);
      } else if (p.key!.keyId !== key.keyId) p.unlock(key);
    }

    for (const p of phones) if (p.key!.keyId !== key.keyId) p.unlock(key);
    const current = deriveSyncKeys(key);
    const expected = new Set([
      ...phones.flatMap((p) => KINDS.flatMap((k) => p.rows(k).map((row) => id(k, row.id)))),
      ...cloud.live(current).map((x) => id(x.c as Kind, x.localId)),
    ].filter((k) => !deleted.has(k)));

    // Past any wait for room.
    clock.t += QUOTA_RETRY_MS;
    for (let i = 0; i < 6; i++) for (const p of phones) await sync(p, cloud);

    const orphans = new Set(phones.flatMap((p) => Object.entries(p.state.v2!.baseline).filter(([, b]) => b.gone).map(([k]) => k)));
    const view = (p: Phone) => stableStringify(Object.fromEntries(KINDS.flatMap((k) => p.rows(k).filter((x) => !orphans.has(id(k, x.id))).map((x) => [id(k, x.id), { data: x.data, track: x.points ? hashOf(x.points.map((q) => q.t)) + x.points.length : null }]))));
    for (const p of phones) {
      expect(Object.keys(p.state.v2!.dirty), `seed ${seed} waiting`).toEqual([]);
      expect(view(p), `seed ${seed} ${p.deviceId}`).toBe(view(phones[0]!));
      for (const k of expected) { const [kind, local] = [k.slice(0, k.indexOf(':')) as Kind, k.slice(k.indexOf(':') + 1)]; expect(p.row(kind, local), `seed ${seed} ${p.deviceId} lost ${k}`).toBeDefined(); }
    }
    const cloudKeys = cloud.live(current).map((x) => id(x.c as Kind, x.localId)).filter((k) => !orphans.has(k)).sort();
    const here = KINDS.flatMap((k) => phones[0]!.rows(k).map((x) => id(k, x.id))).filter((k) => !orphans.has(k)).sort();
    expect(cloudKeys, `seed ${seed} cloud`).toEqual(here);
    return stableStringify({ views: phones.map(view), cursors: phones.map((p) => p.state.v2!.cursor), seqs: cloud.server.items().map((x) => [x.c, x.id, x.seq, x.deleted, x.device]) });
  }

  // A seed that fails must fail every time. (Nonces differ between runs; nothing the engine decides depends on them.)
  it('is the same run for the same seed', async () => {
    for (const seed of [9, 19, 243, 2715]) expect(await run(seed), `seed ${seed}`).toBe(await run(seed));
  });

  it.each(Array.from({ length: 12 }, (_, i) => i * 25))('seeds %i to +24', async (from) => {
    for (let seed = from; seed < from + 25; seed++) await run(seed);
  }, 60_000);
});
