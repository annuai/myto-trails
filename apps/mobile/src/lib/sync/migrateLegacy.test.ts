import { describe, expect, it } from 'vitest';
import { stableStringify } from '@moto-trails/domain';
import { rng } from '../../../../../packages/domain/src/sync/testRandom';
import { deriveSyncKeys } from '@/lib/syncCrypto';
import { MAX_ROUTE_TRIES, MigrationStopped, beginMigration, upgradeSyncStore, type MigrationApi } from './migrateLegacy';
import type { SyncApi } from './runSync';
import { SyncKeyRejected, SyncLimited } from './runSyncV2';
import { initialState, scan } from './syncCore';
import { createCloud, createPhone, points, testKey, type Cloud, type Kind, type Phone } from './testFakes';
import { encodeTrack } from './trackCodec';

const KEY = testKey(1);
const SYNCED: Kind[] = ['ride', 'trip', 'todo'];

function world(n = 2) {
  const clock = { t: 1_700_000_000_000 };
  const cloud = createCloud(clock);
  const phones = Array.from({ length: n }, (_, i) => { const p = createPhone(`phone-${'abcde'[i]!.repeat(8)}`, clock); p.set({ enabled: true }); return p; });
  return { clock, cloud, phones, a: phones[0]!, b: phones[1]! };
}
const legacy = (p: Phone, cloud: Cloud) => p.legacySync(cloud.legacyApi(p.deviceId));
/** This phone makes the cloud key. */
const start = (p: Phone) => { p.key = KEY; p.set(beginMigration(p.state, KEY, { keyId: KEY.keyId })); };
/** Setting up never writes in plaintext: every move in this file runs with both plaintext writes forbidden, and checked afterwards. */
async function migrate(p: Phone, cloud: Cloud, api: Partial<MigrationApi> = {}, old: Partial<SyncApi> = {}) {
  const writes: string[] = [];
  const refuse = (what: string) => async (): Promise<never> => { writes.push(what); throw new Error('plaintext'); };
  try { return await p.migrate({ ...cloud.api, ...api }, { ...cloud.legacyApi(p.deviceId), ...old, push: refuse('push'), putTrack: refuse('putTrack') }); } finally { expect(writes).toEqual([]); }
}
const name = (p: Phone, kind: Kind, id: string) => p.row(kind, id)?.data.name;
const noPlaintext = (cloud: Cloud, ...words: string[]) => { const all = JSON.stringify(cloud.server.items()); for (const w of words) expect(all).not.toContain(w); };

/** Two phones in step over plaintext sync. */
async function inStep() {
  const w = world();
  w.a.edit('ride', 'r1', { name: 'Ghat' }, points(8));
  w.a.edit('ride', 'r2', { name: 'No route' });
  w.a.edit('trip', 't1', { name: 'Coast' });
  w.a.edit('todo', 'd1', { name: 'Chain' });
  await legacy(w.a, w.cloud); await legacy(w.b, w.cloud);
  return w;
}

describe('moving off plaintext sync', () => {
  it('keeps the stored state of an older version, adding the new fields', () => {
    const old = { ...initialState('phone-aaaaaaaa'), enabled: true, baseline: { 'ride:r1': { hash: 'x', serverUpdatedAt: 1 } } };
    expect(upgradeSyncStore(old)).toEqual({ ...old, v2: null, migration: null });
  });

  it('moves everything, rides without a route too, and only then retires the plaintext', async () => {
    const { cloud, a, b } = await inStep();
    start(a);
    expect(await migrate(a, cloud)).toBe('done');
    expect(cloud.retired()).toBe(true);
    expect(cloud.live(deriveSyncKeys(KEY)).map((x) => x.localId).sort()).toEqual(['d1', 'r1', 'r2', 't1']);
    noPlaintext(cloud, 'Ghat', 'Coast', 'Chain');
    b.unlock(KEY);
    await b.sync(cloud.api);
    expect(b.rows('ride')).toHaveLength(2);
    expect(b.row('ride', 'r1')!.points).toHaveLength(8);
    expect(b.state.v2!.dirty).toEqual({});
  });

  it('first brings over what only the server holds', async () => {
    const { cloud, a, b } = world();
    a.edit('ride', 'r1', { name: 'Only on the server and A' }, points(8));
    await legacy(a, cloud);
    b.set({ enabled: false });
    start(b);
    expect(await migrate(b, cloud)).toBe('done');
    expect(b.row('ride', 'r1')!.points).toHaveLength(8);
  });

  it('does not upload plaintext for a rider who never synced', async () => {
    const { cloud, a } = world();
    a.set({ enabled: false });
    a.edit('ride', 'r1', { name: 'Private' }, points(3));
    start(a);
    expect(await migrate(a, cloud, {}, { push: async () => { throw new Error('plaintext'); }, putTrack: async () => { throw new Error('plaintext'); } })).toBe('done');
    expect(cloud.live(deriveSyncKeys(KEY))).toHaveLength(1);
  });

  it('fetches again a route this phone says it has and does not', async () => {
    const { cloud, b } = await inStep();
    b.stores.ride.setState({ rows: b.rows('ride').map(({ points: _, ...r }) => r) });
    start(b);
    expect(await migrate(b, cloud)).toBe('done');
    expect(b.row('ride', 'r1')!.points).toHaveLength(8);
  });

  it('does not freeze plaintext sync while the pull is incomplete', async () => {
    const { cloud, a } = world();
    const b = createPhone('phone-zzzzzzzz', { t: 1_700_000_100_000 });
    a.edit('ride', 'r1', { name: 'Ghat' }, points(8));
    await legacy(a, cloud);
    start(b);
    await expect(migrate(b, cloud, {}, { getTrack: async () => null })).rejects.toBeInstanceOf(MigrationStopped);
    expect(cloud.legacy.frozen()).toBe(false);
    expect(b.state.migration!.step).toBe('upload');
    expect(await migrate(b, cloud)).toBe('done');
  });

  /** Runs `write` on the other phone, over plaintext sync, after the last plaintext pull and before the keyring lands. */
  const between = (cloud: Cloud, b: Phone, write: () => void | Promise<void>): Partial<MigrationApi> => ({
    putKeyring: async (body) => { await write(); await legacy(b, cloud); return cloud.api.putKeyring(body); },
  });

  it('reads what another phone wrote between the last pull and the freeze, though that phone never comes back', async () => {
    const { cloud, a, b } = await inStep();
    b.edit('todo', 'd2', { name: 'To be deleted' });
    await legacy(b, cloud); await legacy(a, cloud);
    start(a);
    const late = between(cloud, b, async () => {
      // A route that was still uploading, for a ride this phone already has.
      await cloud.legacyApi(b.deviceId).putTrack('r2', encodeTrack(points(6)));
      b.edit('ride', 'r9', { name: 'Late ride' }, points(4));
      b.edit('trip', 't1', { name: 'Coast, edited late' });
      b.edit('todo', 'd1', { name: 'Chain, edited late' });
      b.remove('todo', 'd2');
    });
    expect(await migrate(a, cloud, late)).toBe('done');
    expect(cloud.legacy.recs.size).toBe(0);
    const c = createPhone('phone-cccccccc', { t: 1_800_000_000_000 });
    c.unlock(KEY);
    await c.sync(cloud.api);
    for (const p of [a, c]) {
      expect(name(p, 'ride', 'r9')).toBe('Late ride');
      expect(p.row('ride', 'r9')!.points).toHaveLength(4);
      expect(name(p, 'trip', 't1')).toBe('Coast, edited late');
      expect(name(p, 'todo', 'd1')).toBe('Chain, edited late');
    }
    for (const p of [a, c]) expect(p.row('ride', 'r2')!.points).toHaveLength(6);
    // A delete seen only in the frozen copy is not believed: the record comes along, and can be deleted again.
    expect(name(c, 'todo', 'd2')).toBe('To be deleted');
  });

  it('keeps both sides when this phone changed the same records before the freeze', async () => {
    const { cloud, clock, a, b } = await inStep();
    start(a);
    const late = between(cloud, b, () => {
      a.edit('todo', 'd1', { name: 'Chain, on A, earlier' });
      b.edit('ride', 'r1', { name: 'Ghat, on B' });
      b.edit('todo', 'd1', { name: 'Chain, on B, later' });
      b.edit('trip', 't1', { name: 'Coast, on B, earlier' });
      clock.t += 1000;
      a.edit('ride', 'r1', { name: 'Ghat, on A' });
      a.edit('trip', 't1', { name: 'Coast, on A, later' });
      // The trip has no edit time of its own: what the watcher noted stands for it.
      a.set(scan(a.state, a.adapters, clock.t));
    });
    // The state is mid-migration, where the watcher does not scan.
    expect(await migrate(a, cloud, late)).toBe('done');
    expect(a.rows('ride').map((r) => r.data.name).sort()).toEqual(['Ghat, on A (other phone)', 'Ghat, on B', 'No route']);
    for (const r of a.rows('ride').filter((x) => String(x.data.name).startsWith('Ghat'))) expect(r.points).toHaveLength(8);
    expect(name(a, 'todo', 'd1')).toBe('Chain, on B, later');
    expect(name(a, 'trip', 't1')).toBe('Coast, on A, later');
    expect(cloud.live(deriveSyncKeys(KEY)).filter((x) => x.c === 'ride')).toHaveLength(3);
  });

  it('does not retire until the frozen copy has been read, however often the read is cut short', async () => {
    const { cloud, a, b } = await inStep();
    start(a);
    const late = between(cloud, b, () => b.edit('ride', 'r9', { name: 'Late ride' }, points(4)));
    const noTrack: Partial<SyncApi> = { getTrack: async (id) => (id === 'r9' ? null : cloud.legacyApi(a.deviceId).getTrack(id)) };
    await expect(migrate(a, cloud, late, noTrack)).rejects.toBeInstanceOf(MigrationStopped);
    expect([cloud.legacy.frozen(), cloud.retired(), a.state.migration!.step]).toEqual([true, false, 'upload']);
    expect(await migrate(a, cloud)).toBe('done');
    expect(a.row('ride', 'r9')!.points).toHaveLength(4);
  });

  it('reads the frozen copy of a rider who never synced on this phone, without sending any plaintext', async () => {
    const { cloud, a, b } = world();
    a.set({ enabled: false });
    a.edit('ride', 'mine', { name: 'Private' }, points(3));
    start(a);
    b.edit('todo', 'd1', { name: 'From B' });
    const refuse = async (): Promise<never> => { throw new Error('plaintext'); };
    expect(await migrate(a, cloud, between(cloud, b, () => undefined), { push: refuse, putTrack: refuse })).toBe('done');
    expect(name(a, 'todo', 'd1')).toBe('From B');
    expect(cloud.live(deriveSyncKeys(KEY))).toHaveLength(2);
  });

  it('does not retire while a route has not gone up', async () => {
    const { cloud, a } = await inStep();
    start(a);
    cloud.quota.prepare = true;
    expect(await migrate(a, cloud)).toBe('waiting');
    expect(cloud.retired()).toBe(false);
    expect(a.state.migration!.note).toMatch(/^1 item /);
    cloud.quota.prepare = false;
  });

  it('does not retire when the cloud copy cannot take every record', async () => {
    const { cloud, a } = world();
    for (let i = 0; i < 1001; i++) a.stores.todo.setState({ rows: [...a.rows('todo'), { id: `t${i}`, updatedAt: 1, data: { name: `${i}` } }] });
    await legacy(a, cloud);
    start(a);
    for (let i = 0; i < 3; i++) expect(await migrate(a, cloud)).toBe('waiting');
    expect(cloud.retired()).toBe(false);
    expect(a.state.migration!.note).toMatch(/^1 item /);
    expect(a.rows('todo')).toHaveLength(1001);
    expect(a.state.v2!.blocked).toBe('quota');
  });

  it('checks each record by name before it asks, whatever the counts say', async () => {
    const { cloud, a } = await inStep();
    start(a);
    // A cloud copy that has plenty of records, but not one of ride r2.
    let asked = false;
    const res = await migrate(a, cloud, {
      manifest: async (after) => { const page = await cloud.api.manifest(after); return { ...page, items: page.items.slice(1) }; },
      retireLegacy: async () => { asked = true; return 'ok'; },
    });
    expect(res).toBe('waiting');
    expect(asked).toBe(false);
  });

  it('counts a record the rider deleted on the way as gone, not missing', async () => {
    const { cloud, clock, a } = await inStep();
    start(a);
    cloud.quota.prepare = true; // holds the move open
    await migrate(a, cloud);
    a.remove('todo', 'd1');
    cloud.quota.prepare = false;
    clock.t += 3_600_000;
    expect(await migrate(a, cloud)).toBe('done');
  });

  it.each(['deleted', 'deleted and written again'] as const)('does not wait for the route of a ride the old copy had %s by the freeze', async (what) => {
    const { cloud, a, b } = await inStep();
    start(a);
    const late: Partial<MigrationApi> = { putKeyring: async (body) => {
      b.remove('ride', 'r1'); await legacy(b, cloud);
      if (what !== 'deleted') { b.stores.ride.setState({ rows: [...b.rows('ride'), { id: 'r1', updatedAt: 1_800_000_000_000, data: { name: 'Again' } }] }); b.scan(); await legacy(b, cloud); }
      a.stores.ride.setState({ rows: a.rows('ride').map(({ points: _, ...r }) => r) });
      return cloud.api.putKeyring(body);
    } };
    expect(await migrate(a, cloud, late)).toBe('done');
    expect(a.row('ride', 'r1')).toBeDefined();
  });

  it('brings back the route of a ride removed here and then edited on a phone that lacked it', async () => {
    const { cloud, a, b } = await inStep();
    b.stores.ride.setState({ rows: b.rows('ride').map(({ points: _, ...r }) => r) });
    a.remove('ride', 'r1');
    start(a);
    await expect(migrate(a, cloud, { sync: async (q) => { if (q.push.length) throw new SyncLimited(); return cloud.api.sync(q); } })).resolves.toBe('waiting');
    b.unlock(KEY);
    b.edit('ride', 'r1', { name: 'Ghat, edited later' });
    await b.sync(cloud.api);
    for (let i = 0; i < 4; i++) await migrate(a, cloud);
    expect(a.state.migration).toBeNull();
    expect([name(a, 'ride', 'r1'), a.row('ride', 'r1')!.points?.length]).toEqual(['Ghat, edited later', 8]);
  });

  it('says so and stops when another phone made the cloud key first', async () => {
    const { cloud, a } = await inStep();
    cloud.keyring(testKey(7));
    start(a);
    await expect(migrate(a, cloud)).rejects.toMatchObject({ reason: 'other_keyring' });
    expect(a.state.migration).toBeNull();
    expect(a.state.v2).toBeNull();
    expect(Object.keys(a.state.baseline).length).toBeGreaterThan(0);
  });

  it('a phone that joins later keeps both sides of what changed on each', async () => {
    const { cloud, a, b } = await inStep();
    b.edit('ride', 'r1', { name: 'Edited on B, never sent' });
    start(a);
    await migrate(a, cloud);
    a.edit('ride', 'r1', { name: 'Edited on A after the move' });
    await a.sync(cloud.api);
    b.unlock(KEY);
    await b.sync(cloud.api); await a.sync(cloud.api);
    for (const p of [a, b]) expect(p.rows('ride').map((r) => r.data.name).sort()).toEqual(['Edited on A after the move', 'Edited on B, never sent (other phone)', 'No route']);
  });
});

describe('setting up sends nothing in plaintext', () => {
  // The helper `migrate` fails a test on any plaintext write; before `pullOnly` these two phones sent theirs while setting up.
  it('from a phone that never synced, though the server holds another phone\'s things', async () => {
    const { cloud, a, b } = world();
    b.edit('todo', 'd1', { name: 'From B' });
    await legacy(b, cloud);
    a.set({ enabled: false });
    a.edit('ride', 'mine', { name: 'Private' }, points(3));
    start(a);
    expect(await migrate(a, cloud)).toBe('done');
    expect(cloud.live(deriveSyncKeys(KEY))).toHaveLength(2);
  });

  it('with changes still waiting for plaintext sync, which go up encrypted instead', async () => {
    const { cloud, a } = await inStep();
    a.edit('ride', 'r1', { name: 'Not sent' });
    a.edit('ride', 'new', { name: 'Never sent' }, points(3));
    start(a);
    expect(await migrate(a, cloud)).toBe('done');
    expect(cloud.live(deriveSyncKeys(KEY)).map((x) => x.data.name)).toEqual(expect.arrayContaining(['Not sent', 'Never sent']));
  });

  it('keeps a trip edited during the move over a write made elsewhere before it', async () => {
    const { cloud, clock, a, b } = await inStep();
    a.edit('trip', 't1', { name: 'Coast, A, before' });
    start(a);
    expect(await migrate(a, cloud, { putKeyring: async (body) => {
      b.edit('trip', 't1', { name: 'Coast, B' }); await legacy(b, cloud); clock.t += 1000;
      a.edit('trip', 't1', { name: 'Coast, A, during' });
      return cloud.api.putKeyring(body);
    } })).toBe('done');
    expect(name(a, 'trip', 't1')).toBe('Coast, A, during');
  });

  it('keeps a trip edited before the move behind a later edit made elsewhere', async () => {
    const { cloud, clock, a, b } = await inStep();
    a.edit('trip', 't1', { name: 'Coast, A, earlier' });
    b.edit('trip', 't1', { name: 'Coast, B, later' });
    await legacy(b, cloud);
    clock.t += 1000;
    start(a);
    expect(await migrate(a, cloud)).toBe('done');
    expect(name(a, 'trip', 't1')).toBe('Coast, B, later');
  });
});

describe('deletes made while plaintext sync takes no more writes', () => {
  const joins = async (p: Phone, cloud: Cloud) => { p.unlock(KEY); await p.sync(cloud.api); };

  it('stay deleted when the phone joins', async () => {
    const { cloud, a, b } = await inStep();
    start(a);
    await migrate(a, cloud);
    b.remove('todo', 'd1'); b.remove('ride', 'r1');
    await joins(b, cloud);
    await a.sync(cloud.api); await b.sync(cloud.api);
    for (const p of [a, b]) expect([p.row('todo', 'd1'), p.row('ride', 'r1')]).toEqual([undefined, undefined]);
  });

  // Noted by plaintext sync only, as by an app from before removals were noted.
  it('carry over when only plaintext sync noted them', async () => {
    const { cloud, a, b } = await inStep();
    start(a);
    await migrate(a, cloud);
    b.remove('todo', 'd1');
    for (const x of b.bindings) delete x.removedAt;
    for (const x of b.adapters) delete x.removedAt;
    await joins(b, cloud);
    await a.sync(cloud.api);
    for (const p of [a, b]) expect(p.row('todo', 'd1')).toBeUndefined();
  });

  it('are sent by a joining phone that removed its copy before it ever went up', async () => {
    const { cloud, a, b } = await inStep();
    cloud.keyring(KEY);
    b.unlock(KEY);
    // The cloud copy is empty: B queues what it holds, then the rider removes one before the day's writes allow it.
    await b.sync({ ...cloud.api, sync: async (q) => { if (q.push.length) throw new SyncLimited(); return cloud.api.sync(q); } });
    b.remove('todo', 'd1');
    // Another phone's untouched copy gets up first.
    await joins(a, cloud);
    await b.sync(cloud.api); await a.sync(cloud.api);
    for (const p of [a, b]) expect(p.row('todo', 'd1')).toBeUndefined();
  });

  it('give way to a later edit made elsewhere', async () => {
    const { cloud, a, b } = await inStep();
    start(a);
    await migrate(a, cloud);
    b.remove('todo', 'd1');
    a.edit('todo', 'd1', { name: 'Edited after the delete' });
    await a.sync(cloud.api);
    await joins(b, cloud);
    expect(name(b, 'todo', 'd1')).toBe('Edited after the delete');
  });

  it('stay deleted when made during the first pull, before any scan', async () => {
    const { cloud, a, b } = await inStep();
    start(a);
    await migrate(a, cloud);
    b.unlock(KEY);
    let removed = false;
    await b.sync({ ...cloud.api, sync: async (q) => {
      const res = await cloud.api.sync(q);
      // The store write alone: no watcher scan before the page is applied.
      if (!removed) { removed = true; const scan = b.scan; b.scan = () => {}; b.remove('todo', 'd1'); b.scan = scan; }
      return res;
    } });
    await b.sync(cloud.api); await a.sync(cloud.api);
    for (const p of [a, b]) expect(p.row('todo', 'd1')).toBeUndefined();
  });

  it('reach the cloud copy even when it does not hold the record yet', async () => {
    const { cloud, b } = await inStep();
    cloud.keyring(KEY);
    b.remove('todo', 'd1');
    await joins(b, cloud);
    await b.sync(cloud.api);
    expect(cloud.server.items().filter((x) => x.c === 'todo').map((x) => x.deleted)).toEqual([true]);
    expect(b.row('todo', 'd1')).toBeUndefined();
  });

  it('are not undone by another phone sending its untouched copy for the first time', async () => {
    const { cloud, a, b } = await inStep();
    start(a);
    await expect(migrate(a, cloud, { sync: async (q) => { if (q.push.length) throw new SyncLimited(); return cloud.api.sync(q); } })).resolves.toBe('waiting');
    b.unlock(KEY);
    // B reads the cloud copy before A has sent anything, and sends only after A's delete is up.
    await b.sync({ ...cloud.api, sync: async (q) => { if (q.push.length) throw new SyncLimited(); return cloud.api.sync(q); } });
    a.remove('todo', 'd1');
    expect(await migrate(a, cloud)).toBe('done');
    await b.sync(cloud.api); await a.sync(cloud.api);
    for (const p of [a, b]) expect(p.row('todo', 'd1')).toBeUndefined();
  });

  it('win over another phone\'s untouched copy that got up before them', async () => {
    const { cloud, a, b } = await inStep();
    start(a);
    await expect(migrate(a, cloud, { sync: async (q) => { if (q.push.length) throw new SyncLimited(); return cloud.api.sync(q); } })).resolves.toBe('waiting');
    await joins(b, cloud);
    a.remove('todo', 'd1');
    for (let i = 0; i < 3; i++) await migrate(a, cloud);
    await b.sync(cloud.api);
    for (const p of [a, b]) expect(p.row('todo', 'd1')).toBeUndefined();
  });

  for (const [when, run] of [
    ['before the move began', async (a: Phone, cloud: Cloud) => { a.remove('todo', 'd1'); a.remove('ride', 'r1'); start(a); return migrate(a, cloud); }],
    ['between the last pull and the freeze', async (a: Phone, cloud: Cloud) => {
      start(a);
      return migrate(a, cloud, { putKeyring: async (body) => { a.remove('todo', 'd1'); a.remove('ride', 'r1'); return cloud.api.putKeyring(body); } });
    }],
  ] as const) {
    it(`stay deleted on the phone that moves, made ${when}`, async () => {
      const { cloud, a, b } = await inStep();
      expect(await run(a, cloud)).toBe('done');
      expect([a.row('todo', 'd1'), a.row('ride', 'r1')]).toEqual([undefined, undefined]);
      await joins(b, cloud);
      expect([b.row('todo', 'd1'), b.row('ride', 'r1')]).toEqual([undefined, undefined]);
    });
  }
});

describe('a record deleted during the move', () => {
  /** The first full pull has run and nothing could be sent. */
  const held = async (a: Phone, cloud: Cloud) => {
    start(a);
    await expect(migrate(a, cloud, { sync: async (q) => { if (q.push.length) throw new SyncLimited(); return cloud.api.sync(q); } })).resolves.toBe('waiting');
  };

  it('before it reached the new copy does not keep the old one for ever', async () => {
    const { cloud, a } = await inStep();
    await held(a, cloud);
    a.remove('todo', 'd1'); a.remove('ride', 'r1');
    expect(await migrate(a, cloud)).toBe('done');
    expect(cloud.retired()).toBe(true);
    expect(cloud.server.items().filter((x) => x.deleted)).toHaveLength(2);
  });

  // Turning sync off and on mid-move starts the bookkeeping afresh, with nothing to say the record was ever here.
  it('is sent even when the bookkeeping about it is gone', async () => {
    const { cloud, a } = await inStep();
    await held(a, cloud);
    a.reset();
    a.remove('todo', 'd1');
    expect(await migrate(a, cloud)).toBe('done');
    expect(a.row('todo', 'd1')).toBeUndefined();
  });

  it('is not made up for a list that lost it: the old copy is kept', async () => {
    const { cloud, a } = await inStep();
    await held(a, cloud);
    a.stores.todo.setState({ rows: [] });
    expect(await migrate(a, cloud)).toBe('waiting');
    expect(cloud.retired()).toBe(false);
    expect(cloud.server.items().filter((x) => x.deleted)).toHaveLength(0);
  });
});

describe('a route the old copy cannot give back', () => {
  const bad: [string, Uint8Array | null][] = [['missing', null], ['damaged', new Uint8Array([1, 2, 3])]];
  const lose = (cloud: Cloud, p: Phone, id: string, bytes: Uint8Array | null): Partial<SyncApi> => ({ getTrack: async (x) => (x === id ? bytes : cloud.legacyApi(p.deviceId).getTrack(x)) });
  /** Runs the move until it stops throwing; how many runs it took. */
  const until = async (run: () => Promise<string>) => {
    for (let i = 1; i < 10; i++) { try { return [i, await run()] as const; } catch (e) { if (!(e instanceof MigrationStopped)) throw e; } }
    throw new Error('stalled');
  };

  it.each(bad)('is gone on without after a few tries when %s before the freeze', async (_what, bytes) => {
    const { cloud } = await inStep();
    const c = createPhone('phone-cccccccc', { t: 1_800_000_000_000 });
    start(c);
    const [runs, result] = await until(() => migrate(c, cloud, {}, lose(cloud, c, 'r1', bytes)));
    expect([runs, result]).toEqual([MAX_ROUTE_TRIES + 1, 'waiting']);
    expect(c.state.migration!.note).toMatch(/^1 ride route /);
    expect([c.rows('ride').length, name(c, 'ride', 'r1')]).toEqual([2, 'Ghat']);
    expect(cloud.retired()).toBe(false);
    expect(cloud.legacy.recs.size).toBeGreaterThan(0);
    // Sync runs meanwhile.
    c.edit('todo', 'later', { name: 'Written after' });
    expect(await migrate(c, cloud, {}, lose(cloud, c, 'r1', bytes))).toBe('waiting');
    expect(cloud.live(deriveSyncKeys(KEY)).map((x) => x.localId)).toContain('later');
    // It can be read again: it comes over, goes up, and the old copy may go.
    expect((await until(() => migrate(c, cloud).then((x) => { if (x !== 'done') throw new MigrationStopped('legacy_incomplete'); return x; })))[1]).toBe('done');
    expect(c.row('ride', 'r1')!.points).toHaveLength(8);
    const d = createPhone('phone-dddddddd', { t: 1_900_000_000_000 });
    d.unlock(KEY);
    await d.sync(cloud.api);
    expect(d.row('ride', 'r1')!.points).toHaveLength(8);
  });

  it.each(bad)('is gone on without when %s in the frozen copy', async (_what, bytes) => {
    const { cloud, a, b } = await inStep();
    start(a);
    const late: Partial<MigrationApi> = { putKeyring: async (body) => { b.edit('ride', 'r9', { name: 'Late' }, points(4)); b.edit('ride', 'r8', { name: 'Later' }, points(4)); await legacy(b, cloud); return cloud.api.putKeyring(body); } };
    const old: Partial<SyncApi> = { getTrack: async (id) => (id === 'r9' || id === 'r8' ? bytes : cloud.legacyApi(a.deviceId).getTrack(id)) };
    const [runs, result] = await until(() => migrate(a, cloud, late, old));
    expect([runs, result]).toEqual([MAX_ROUTE_TRIES, 'waiting']);
    expect(a.state.migration!.note).toMatch(/^2 ride routes /);
    expect([name(a, 'ride', 'r9'), name(a, 'ride', 'r8')]).toEqual(['Late', 'Later']);
    expect(cloud.live(deriveSyncKeys(KEY))).toHaveLength(6);
    expect(cloud.retired()).toBe(false);
    // The rider deletes them: nothing is left to wait for.
    a.remove('ride', 'r9'); a.remove('ride', 'r8');
    expect(await migrate(a, cloud, {}, old)).toBe('done');
  });
});

// ---- Phones on plaintext sync move over one at a time, with dropped answers and limits, from a seed.
describe('migration', () => {
  async function run(seed: number) {
    const r = rng(seed);
    const { cloud, clock, phones } = world(2 + r.int(2));
    const creator = phones[0]!;
    const deleted = new Set<string>();
    for (const p of phones) {
      for (const b of p.bindings) {
        const apply = b.apply;
        b.apply = (ops) => { for (const op of ops) if (op.type === 'remove' && !deleted.has(`${b.collection}:${op.id}`)) throw new Error(`seed ${seed}: sync removed ${b.collection}:${op.id}`); apply(ops); };
      }
    }
    let made = 0, started = false;
    const act = (p: Phone) => {
      const kind = r.pick(['ride', 'ride', 'trip', 'todo'] as const);
      const rows = p.rows(kind), value = r.pick(['a', 'b', 'c']);
      const choice = rows.length ? r.int(4) : 0;
      if (choice === 0) { const n = `${kind[0]}${made++}`; return p.edit(kind, n, { name: `secret-${value}` }, kind === 'ride' && r.int(4) ? points(2 + r.int(3), made) : undefined); }
      const row = r.pick(rows);
      if (choice === 1) { deleted.add(`${kind}:${row.id}`); return p.remove(kind, row.id); }
      return p.edit(kind, row.id, { name: `secret-${value}` });
    };
    const fail = () => { if (r.int(10) === 0) throw new Error('dropped'); };
    // A rate limit answers before anything is applied.
    const limit = () => { if (r.int(30) === 0) throw new SyncLimited(); };
    const flaky = (p: Phone): MigrationApi => ({
      ...cloud.api,
      sync: async (q) => { fail(); limit(); const res = await cloud.api.sync(q); if (r.int(8) === 0) act(p); fail(); return res; },
      putKeyring: async (body) => { fail(); if (r.int(2)) { const o = r.pick(phones.slice(1)); act(o); await o.legacySync(cloud.legacyApi(o.deviceId)).catch(() => undefined); } const res = await cloud.api.putKeyring(body); fail(); return res; },
      retireLegacy: async () => { fail(); const res = await cloud.api.retireLegacy(); fail(); return res; },
      manifest: async (after) => { fail(); return cloud.api.manifest(after); },
    });
    const old = (p: Phone): SyncApi => { const api = cloud.legacyApi(p.deviceId); return { ...api, push: async (d, c) => { fail(); const res = await api.push(d, c); fail(); return res; }, putTrack: async (id, b) => { fail(); return api.putTrack(id, b); } }; };
    const expected = (e: unknown) => { if (!(e instanceof MigrationStopped || e instanceof SyncLimited || e instanceof SyncKeyRejected || (e instanceof Error && (e.message === 'dropped' || e.message === 'upgrade_required')))) throw e; };
    const onServer = () => !!cloud.server.getKeyring();
    const step = async (p: Phone, faults: boolean) => {
      if (p.state.migration) await migrate(p, cloud, faults ? flaky(p) : {}, faults ? old(p) : {});
      else if (p.state.v2) await p.sync(faults ? flaky(p) : cloud.api);
      else await p.legacySync(faults ? old(p) : cloud.legacyApi(p.deviceId));
    };

    for (let i = 0; i < 70; i++) {
      const p = r.pick(phones);
      const what = r.int(20);
      if (what < 9) act(p);
      else if (what < 17) await step(p, true).catch(expected);
      else if (!started && i > 15 && p === creator) { started = true; start(creator); }
      else if (p !== creator && onServer() && !p.state.v2) p.unlock(KEY);
    }
    if (!started) start(creator);
    // Whatever any phone or the plaintext server still holds, and nobody deleted, must survive.
    const keys = new Set([
      ...phones.flatMap((p) => SYNCED.flatMap((k) => p.rows(k).map((x) => `${k}:${x.id}`))),
      ...[...cloud.legacy.recs.values()].filter((x) => !x.deleted).map((x) => `${x.kind}:${x.id}`),
    ].filter((k) => !deleted.has(k)));
    const routes = new Set(phones.flatMap((p) => p.rows('ride').filter((x) => x.points?.length).map((x) => x.id)).filter((id) => !deleted.has(`ride:${id}`)));
    for (let i = 0; i < 8; i++) {
      clock.t += 3_600_000;
      await step(creator, false);
      for (const p of phones.slice(1)) { if (!p.state.v2 && onServer()) p.unlock(KEY); await step(p, false); }
    }
    const view = (p: Phone) => stableStringify(Object.fromEntries(SYNCED.flatMap((k) => p.rows(k).map((x) => [`${k}:${x.id}`, { data: x.data, points: x.points?.length ?? 0 }]))));
    for (const p of phones) {
      expect(view(p), `seed ${seed} ${p.deviceId}`).toBe(view(creator));
      for (const k of keys) expect(view(p), `seed ${seed} ${p.deviceId} lost ${k}`).toContain(`"${k}"`);
      for (const id of routes) expect(p.row('ride', id)?.points?.length, `seed ${seed} route ${id}`).toBeGreaterThan(0);
    }
    noPlaintext(cloud, 'secret-');
    expect(creator.state.migration, `seed ${seed} not retired`).toBeNull();
    if (cloud.retired()) expect(cloud.legacy.recs.size).toBe(0);
    else expect(creator.state.migration?.note, `seed ${seed} silent`).toBeTruthy();
    return cloud.retired();
  }

  it.each(Array.from({ length: 8 }, (_, i) => i * 25))('seeds %i to +24', async (from) => {
    let retired = 0;
    for (let seed = from; seed < from + 25; seed++) retired += Number(await run(seed));
    expect(retired).toBeGreaterThan(12);
  }, 60_000);
});

// ---- Deletes during and after the move, with dropped answers, limits and one route that cannot be read.
describe('deletes during the move', () => {
  async function run(seed: number) {
    const r = rng(seed);
    const { cloud, clock, phones } = world(2 + r.int(2));
    const creator = phones[0]!;
    const all: [Kind, string][] = [];
    for (let i = 0, n = 4 + r.int(14); i < n; i++) {
      const p = r.pick(phones), kind = r.pick(SYNCED), id = `${kind[0]}${i}`;
      p.edit(kind, id, { name: id }, kind === 'ride' ? points(3, i) : undefined);
      all.push([kind, id]);
      await legacy(p, cloud);
    }
    for (const p of [...phones, ...phones]) await legacy(p, cloud);
    const badRoute = r.int(2) ? r.pick([...all.filter(([k]) => k === 'ride').map(([, id]) => id), 'none']) : 'none';
    const deleted = new Set<string>();
    const del = (p: Phone) => {
      // Not covered: a delete another phone gets to the old copy before the freeze can come back from a phone that never pulled it.
      if (p !== creator && !cloud.legacy.frozen()) return;
      const kind = r.pick(SYNCED), rows = p.rows(kind);
      if (!rows.length) return;
      for (const row of r.int(8) === 0 ? [...rows] : [r.pick(rows)]) { deleted.add(`${kind}:${row.id}`); p.remove(kind, row.id); }
    };
    if (r.int(2)) del(creator);
    start(creator);
    const fail = () => { if (r.int(10) === 0) throw new Error('dropped'); };
    const maybe = (p: Phone) => { if (r.int(8) === 0) del(p); };
    const old = (p: Phone, faults: boolean): SyncApi => {
      const o = cloud.legacyApi(p.deviceId);
      return { ...o, pull: async (q) => { if (faults) fail(); const res = await o.pull({ ...q, limit: 4 }); if (faults) maybe(p); return res; }, getTrack: async (id) => (id === badRoute ? null : o.getTrack(id)) };
    };
    const flaky = (p: Phone): MigrationApi => ({
      ...cloud.api,
      sync: async (q) => { fail(); if (r.int(30) === 0) throw new SyncLimited(); const res = await cloud.api.sync(q); maybe(p); fail(); return res; },
      putKeyring: async (b) => { maybe(p); fail(); const res = await cloud.api.putKeyring(b); maybe(p); fail(); return res; },
      manifest: async (after) => { fail(); maybe(p); return cloud.api.manifest(after); },
    });
    const step = async (p: Phone, faults: boolean) => {
      if (p.state.migration) await p.migrate(faults ? flaky(p) : cloud.api, old(p, faults));
      else if (p.state.v2) await p.sync(faults ? flaky(p) : cloud.api);
      else await legacy(p, cloud);
    };
    const expected = (e: unknown) => { const m = (e as Error).message; if (!(e instanceof MigrationStopped || e instanceof SyncLimited || m === 'dropped' || m === 'upgrade_required')) throw e; };
    const join = (p: Phone) => { if (p !== creator && !p.state.v2 && cloud.server.getKeyring()) p.unlock(KEY); };
    for (let i = 0; i < 40; i++) {
      clock.t += 1000;
      const p = r.pick(phones), what = r.int(10);
      if (what < 3) del(p);
      else if (what < 8) await step(p, true).catch(expected);
      else join(p);
    }
    for (let i = 0; i < 9; i++) { clock.t += 3_600_000; for (const p of phones) { join(p); await step(p, false).catch(expected); } }
    for (const p of phones) {
      for (const [k, id] of all) {
        const row = p.row(k, id);
        if (deleted.has(`${k}:${id}`)) expect(row, `seed ${seed} ${p.deviceId} back ${k}:${id}`).toBeUndefined();
        else {
          expect(row, `seed ${seed} ${p.deviceId} lost ${k}:${id}`).toBeDefined();
          if (k === 'ride' && id !== badRoute) expect(row!.points, `seed ${seed} ${p.deviceId} route ${id}`).toHaveLength(3);
        }
      }
    }
    if (!creator.state.migration?.lost?.length) expect(creator.state.migration, `seed ${seed} not retired`).toBeNull();
    expect(cloud.live(deriveSyncKeys(KEY)), `seed ${seed} cloud`).toHaveLength(all.filter(([k, id]) => !deleted.has(`${k}:${id}`)).length);
  }

  it.each([0, 100])('stay deleted and lose nothing else, seeds from %i', async (from) => {
    for (let seed = from; seed < from + 100; seed++) await run(seed);
  }, 60_000);
});

describe('the plaintext copy at the freeze', () => {
  async function run(seed: number) {
    const r = rng(seed);
    const { cloud, clock, phones } = world(2 + r.int(2));
    const creator = phones[0]!, others = phones.slice(1);
    const deleted = new Set<string>();
    let made = 0;
    const act = (p: Phone) => {
      const kind = r.pick(['ride', 'ride', 'trip', 'todo'] as const);
      const rows = p.rows(kind), choice = rows.length ? r.int(5) : 0;
      const value = `${p.deviceId.slice(6, 7)}${made++}`;
      if (choice === 0) return p.edit(kind, `${kind[0]}${value}`, { name: value }, kind === 'ride' && r.int(4) ? points(2 + r.int(3), made) : undefined);
      const row = r.pick(rows);
      if (choice === 1) { deleted.add(`${kind}:${row.id}`); return p.remove(kind, row.id); }
      return p.edit(kind, row.id, { name: value });
    };
    const quiet = (p: Phone) => legacy(p, cloud);
    for (let i = 0; i < 30; i++) { const p = r.pick(phones); if (r.int(3)) act(p); else await quiet(p); }
    start(creator);
    let frozen: { key: string; data: string; at: number; track: boolean }[] = [];
    const flaky: Partial<MigrationApi> = {
      putKeyring: async (body) => {
        for (let i = r.int(8); i > 0; i--) { const p = r.pick(others); act(p); await quiet(p); }
        if (r.int(3) === 0) act(creator);
        const res = await cloud.api.putKeyring(body);
        frozen = [...cloud.legacy.recs.values()].filter((x) => !x.deleted).map((x) => ({ key: `${x.kind}:${x.id}`, data: stableStringify(x.data), at: x.updatedAt, track: !!x.track }));
        if (r.int(3) === 0) throw new Error('dropped');
        return res;
      },
    };
    const old: Partial<SyncApi> = { pull: async (q) => { if (r.int(6) === 0) throw new Error('dropped'); return cloud.legacyApi(creator.deviceId).pull({ ...q, limit: 3 }); } };
    let done = false;
    for (let i = 0; i < 60 && !done; i++) {
      clock.t += 3_600_000;
      done = (await migrate(creator, cloud, flaky, old).catch((e: unknown) => { if (!(e instanceof MigrationStopped || (e as Error).message === 'dropped')) throw e; return 'waiting'; })) === 'done';
    }
    if (!done) return false;
    const live = cloud.live(deriveSyncKeys(KEY));
    for (const x of frozen) {
      const [kind, id] = x.key.split(':') as [Kind, string];
      if (deleted.has(x.key)) continue;
      const there = creator.rows(kind).filter((row) => row.id === id || row.id.startsWith(`${id}~`));
      const own = creator.row(kind, id);
      // Its data is on the phone that moved, or that phone's own edit of the record is the later one.
      expect(there.some((row) => stableStringify(row.data) === x.data) || (own?.updatedAt ?? 0) > x.at, `seed ${seed} lost ${x.key} ${x.data}`).toBe(true);
      expect(live.some((l) => l.c === kind && l.localId === id), `seed ${seed} not in the cloud ${x.key}`).toBe(true);
      if (x.track) expect(own?.points?.length, `seed ${seed} route ${x.key}`).toBeGreaterThan(0);
    }
    return true;
  }

  it.each([0, 100, 200, 300])('seeds from %i', async (from) => {
    let done = 0;
    for (let seed = from; seed < from + 100; seed++) done += Number(await run(seed));
    expect(done).toBeGreaterThan(80);
  }, 60_000);
});
