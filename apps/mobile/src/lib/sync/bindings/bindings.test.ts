// The real bindings over the real stores. Each phone is its own copy of every module, so two phones never share a store.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNC_COLLECTIONS, isSyncCollection, stableStringify } from '@moto-trails/domain';
import { createCloud, points, testKey, type Cloud } from '../testFakes';

const m = vi.hoisted(() => ({ mem: new Map<string, string>(), removed: [] as string[] }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => m.mem.get(k) ?? null,
  setItem: async (k: string, v: string) => { m.mem.set(k, v); },
  removeItem: async (k: string) => { m.mem.delete(k); },
} }));
vi.mock('@/lib/journalMedia', () => ({ removeMedia: (id: string) => { m.removed.push(id); }, removeAllMedia: () => { m.removed.push('all'); } }));
vi.mock('@/store/location', () => ({ useLocation: { getState: () => ({}) } }));
vi.mock('@/store/recorder', () => ({ useRecorder: { getState: () => ({}) } }));

const KEY = testKey(1);
const clock = { t: 1_700_000_000_000 };
beforeEach(() => { m.removed.length = 0; vi.spyOn(Date, 'now').mockImplementation(() => clock.t); });
afterEach(() => vi.restoreAllMocks());
const tick = () => { clock.t += 1000; };

async function createPhone(deviceId: string) {
  m.mem.clear();
  vi.resetModules();
  const bound = await import('./index');
  const { runSyncV2 } = await import('../runSyncV2');
  const core = await import('../syncCoreV2');
  const { deriveSyncKeys } = await import('@/lib/syncCrypto');
  const migrate = await import('../migrateLegacy');
  const legacyCore = await import('../syncCore');
  const { runSync } = await import('../runSync');
  const adapters = await import('../adapters');
  const stores = {
    rides: (await import('@/store/rides')).useRides, trips: (await import('@/store/trips')).useTrips, todos: (await import('@/store/todos')).useTodos,
    fuel: (await import('@/store/fuel')).useFuel, journal: (await import('@/store/journal')).useJournal, profile: (await import('@/store/profile')).useProfile,
    bike: (await import('@/store/myBike')).useMyBikeStore, places: (await import('@/store/places')).usePlaces, marks: (await import('@/store/marks')).useMarks,
    appearance: (await import('@/store/appearance')).useAppearance, region: (await import('@/store/region')).useRegion, routes: (await import('@/store/routePrefs')).useRoutePrefs,
    alarms: (await import('@/store/alarms')).useAlarms, notifications: (await import('@/store/notifications')).useNotifications, local: (await import('@/store/syncLocal')).useSyncLocal,
    saved: (await import('@/store/savedDestinations')).useSavedDestinations,
  };
  await vi.waitFor(() => expect(bound.boundStores.every((s) => s.persist.hasHydrated())).toBe(true));
  const keys = deriveSyncKeys(KEY);
  let v2 = core.initialV2(KEY.userId, KEY.keyId);
  let state: import('../migrateLegacy').SyncStoreState = { ...legacyCore.initialState(deviceId), v2: null, migration: null };
  const binding = (c: string) => bound.syncBindings.find((b) => b.collection === c)!;
  return {
    deviceId, stores, bound, binding, adapters, keys,
    get v2() { return v2; },
    get state() { return state; },
    set: (patch: Partial<typeof state>) => { state = { ...state, ...patch }; },
    sync: (cloud: Cloud) => runSyncV2({ api: cloud.api, bindings: bound.syncBindings, keys, deviceId, now: () => clock.t, get: () => v2, set: (s) => { v2 = s; } }),
    /** What the edit watcher does after a change. */
    scan() { v2 = core.scanV2(v2, bound.syncBindings, clock.t); },
    legacy: (cloud: Cloud) => runSync({ api: cloud.legacyApi(deviceId), adapters: adapters.syncAdapters, get: () => state, set: (s) => { state = { ...state, ...s }; }, now: () => clock.t }),
    start() { state = { ...state, ...migrate.beginMigration(state, KEY, { keyId: KEY.keyId }) }; },
    unlock() { state = { ...state, ...migrate.joinV2(state, keys) }; v2 = state.v2!; },
    async migrate(cloud: Cloud) {
      const res = await migrate.runMigration({
        store: { get: () => state, set: (patch) => { state = { ...state, ...patch }; if (patch.v2) v2 = patch.v2; } },
        legacy: { api: cloud.legacyApi(deviceId), adapters: adapters.syncAdapters }, api: cloud.api, bindings: bound.syncBindings, keys, now: () => clock.t,
      });
      return res;
    },
    /** Every record this phone would sync. */
    view: () => Object.fromEntries(bound.syncBindings.flatMap((b) => b.list().map((x) => [`${b.collection}:${x.id}`, x.data]))),
  };
}
type Phone = Awaited<ReturnType<typeof createPhone>>;

async function world() {
  const cloud = createCloud(clock);
  cloud.keyring(KEY);
  const a = await createPhone('phone-aaaaaaaa');
  const b = await createPhone('phone-bbbbbbbb');
  return { cloud, a, b };
}
const all = async (cloud: Cloud, ...phones: Phone[]) => { for (const p of phones) { tick(); await p.sync(cloud); } };
const seqs = (cloud: Cloud) => cloud.server.items().map((r) => r.seq).sort((x, y) => x - y);
const BLOB = 'A'.repeat(26);

/** One of everything, written the way the screens write it where a store action exists. */
function fill(p: Phone) {
  tick();
  const s = p.stores;
  s.rides.getState().addRide({
    name: 'Ghat run', startedAt: 1000, durationSec: 60, distanceKm: 42, maxKmh: 80, points: points(20), breaks: [10],
    waypoints: [{ name: 'Dhaba', lat: 13, lng: 77.6, kind: 'food', stopId: 's1', leg: 'arrived' }], clientId: 'local-upload', submission: { status: 'queued', at: 1, trailName: 'x', slug: 'x', clientId: 'local-upload' },
  }, 'r1');
  s.trips.setState({ trips: [{ id: 't1', name: 'Coast', rideIds: ['r1'], createdAt: 1, days: [{ id: 'd1', stops: [{ id: 's1', name: 'Line', kind: 'other', line: { kind: 'gpx', points: [[1, 2], [3, 4]], distanceKm: 3 } }] }] }] });
  s.todos.getState().add({ title: 'Chain', category: 'service', kind: 'date' });
  s.fuel.getState().save(40, 105, '2026-01-01');
  s.journal.getState().add({ id: 'j1', rideKey: 1000, at: 2, kind: 'note', text: 'misty' });
  s.journal.getState().add({ id: 'j2', rideKey: 1000, at: 3, kind: 'photo', width: 10, height: 10 });
  s.journal.getState().rename(1000, 'Monsoon');
  s.profile.getState().addContact({ name: 'Ma', phone: '1', relation: 'Mother' });
  s.profile.getState().addContact({ name: 'Pa', phone: '2', relation: 'Father' });
  s.profile.getState().setLicence({ holder: 'Rider', number: 'KA01', classes: ['MCWG'] });
  s.profile.getState().setVehicle({ regNo: 'KA01AB1', model: 'Himalayan', ownerName: 'Rider' });
  s.profile.getState().setMedical({ bloodGroup: 'O+', organDonor: false });
  s.profile.getState().addPhoto({ id: 'p1', docKind: 'licence', side: 'front', width: 100, height: 60, addedAt: 5 });
  s.places.getState().setPlace('home', { lat: 12.9, lng: 77.5, label: 'Home' });
  s.places.getState().setPlace('work', { lat: 13, lng: 77.6, label: 'Work' });
  s.places.getState().addStrike('home');
  s.saved.getState().save({ name: 'Farm', detail: 'Mysuru', lat: 12.3, lng: 76.6 });
  s.bike.getState().set({ name: 'Bullet', modelYear: 2020, photoUrl: null, ownPhoto: false, bikeModelId: null });
  s.marks.setState({ held: { first_ride: 100 }, services: 2 });
  s.region.getState().setUnit('mi');
  s.routes.getState().set({ avoidTolls: true, voice: false });
  s.appearance.getState().setMapTilt(false);
  s.appearance.getState().setHaptics(false);
  s.notifications.getState().setPref('todos', false);
  s.alarms.getState().set({ key: 'trip:t1', kind: 'trip', refId: 't1', leadMin: 45, goal: 'sunrise' as never });
  p.scan();
}

describe('the bindings', () => {
  it('cover every collection that syncs, and a phone nobody has touched sends nothing', async () => {
    const { a } = await world();
    expect(a.bound.syncBindings.map((b) => b.collection).sort()).toEqual([...SYNC_COLLECTIONS].sort());
    expect(a.bound.syncBindings.every((b) => isSyncCollection(b.collection) && b.ready())).toBe(true);
    expect(a.view()).toEqual({});
  });

  it('are not ready until every store they read has been read from the phone', async () => {
    const { a } = await world();
    vi.spyOn(a.stores.local.persist, 'hasHydrated').mockReturnValue(false);
    vi.spyOn(a.stores.profile.persist, 'hasHydrated').mockReturnValue(false);
    const waiting = a.bound.syncBindings.filter((b) => !b.ready()).map((b) => b.collection);
    for (const c of ['journal_title', 'contact', 'licence', 'vehicle', 'medical', 'document', 'settings', 'badges', 'bike']) expect(waiting).toContain(c);
  });

  it('hash rides, trips and to-dos exactly as plaintext sync did', async () => {
    const { a } = await world();
    fill(a);
    const { hashOf } = await import('../syncCore');
    for (const adapter of a.adapters.syncAdapters) {
      const b = a.binding(adapter.kind);
      expect(b.list().map((x) => [x.id, hashOf(x.data), x.updatedAt])).toEqual(adapter.list().map((x) => [x.id, hashOf(x.data), x.updatedAt]));
      expect(b.list()).toHaveLength(1);
    }
  });

  it('take one of everything to a second phone, and then have nothing more to say', async () => {
    const { cloud, a, b } = await world();
    fill(a);
    await all(cloud, a, b);
    expect(b.view()).toEqual(a.view());
    expect([...new Set(Object.keys(b.view()).map((k) => k.split(':')[0]))].sort()).toEqual([...SYNC_COLLECTIONS].sort());
    const s = b.stores;
    expect(s.rides.getState().rides[0]).toMatchObject({ id: 'r1', breaks: [10], waypoints: [{ stopId: 's1', leg: 'arrived' }] });
    expect(s.rides.getState().rides[0]!.points).toHaveLength(20);
    expect(s.trips.getState().trips[0]!.days![0]!.stops![0]!.line).toMatchObject({ points: [[1, 2], [3, 4]] });
    expect(s.profile.getState()).toMatchObject({ licence: { number: 'KA01' }, vehicle: { regNo: 'KA01AB1' }, medical: { bloodGroup: 'O+', organDonor: false }, photos: [{ id: 'p1' }] });
    expect(s.profile.getState().contacts.filter((c) => c.primary).map((c) => c.name)).toEqual(['Ma']);
    expect(s.journal.getState().titles).toEqual({ 1000: 'Monsoon' });
    expect(s.fuel.getState().history).toEqual([{ from: '2026-01-01', kmPerLitre: 40, pricePerLitre: 105 }]);
    expect(s.places.getState()).toMatchObject({ home: { label: 'Home' }, work: { label: 'Work' }, endStrikes: { home: 0, work: 0 } });
    expect(s.bike.getState().bike).toMatchObject({ name: 'Bullet' });
    expect(s.marks.getState()).toMatchObject({ held: { first_ride: 100 }, services: 2 });
    expect([s.region.getState().unit, s.routes.getState().avoidTolls, s.appearance.getState().mapTilt, s.notifications.getState().prefs.todos]).toEqual(['mi', true, false, false]);
    expect(s.alarms.getState().settings['trip:t1']).toMatchObject({ leadMin: 45 });
    // Per phone: haptics and spoken directions.
    expect([s.appearance.getState().haptics, s.routes.getState().voice]).toEqual([true, true]);
    // The server reads nothing, and what stays on a phone is not in any record.
    const sent = JSON.stringify(cloud.server.items());
    // Words long enough not to turn up in base64 by chance.
    for (const word of ['Ghat run', 'Monsoon', 'Himalayan', 'bloodGroup']) expect(sent).not.toContain(word);
    const opened = JSON.stringify(cloud.live(a.keys));
    for (const word of ['endStrikes', 'local-upload', 'submission', 'haptics', 'voice":false']) expect(opened).not.toContain(word);
    const before = seqs(cloud);
    await all(cloud, a, b, a, b);
    a.scan(); b.scan();
    expect(seqs(cloud)).toEqual(before);
    expect([a.v2.dirty, b.v2.dirty, a.v2.held, b.v2.held]).toEqual([{}, {}, 0, 0]);
  });

  it('send removals of the licence, vehicle, medical details, bike and both places', async () => {
    const { cloud, a, b } = await world();
    fill(a);
    await all(cloud, a, b);
    tick();
    b.stores.profile.getState().setLicence(undefined);
    b.stores.profile.getState().setVehicle(undefined);
    b.stores.profile.getState().setMedical({});
    b.stores.bike.getState().set(null);
    b.stores.places.getState().clearPlace('home'); b.stores.places.getState().clearPlace('work');
    b.scan();
    await all(cloud, b, a, b);
    const p = a.stores.profile.getState();
    expect([p.licence, p.vehicle, p.medical.bloodGroup, a.stores.bike.getState().bike, a.stores.places.getState().home, a.stores.places.getState().work]).toEqual([undefined, undefined, undefined, null, undefined, undefined]);
    expect(a.view()).toEqual(b.view());
    // Filled in again: the removal does not stick.
    tick();
    a.stores.profile.getState().setLicence({ holder: 'Rider', number: 'KA02', classes: [] }); a.scan();
    await all(cloud, a, b);
    expect(b.stores.profile.getState().licence?.number).toBe('KA02');
  });

  it('bring back what a store lost rather than send it as deleted', async () => {
    const { cloud, a, b } = await world();
    fill(a);
    await all(cloud, a, b);
    const before = a.view();
    b.stores.profile.setState({ licence: undefined, vehicle: undefined, contacts: [], medical: {}, photos: [] });
    b.stores.places.setState({ home: undefined, work: undefined });
    b.stores.bike.getState().reset();
    b.stores.marks.setState({ held: {}, services: 0 });
    await all(cloud, b, b, a);
    expect(b.view()).toEqual(before);
    expect(cloud.server.items().filter((r) => r.deleted)).toEqual([]);
  });

  it('a new phone\'s defaults never overwrite the rider\'s settings; each setting goes to its latest change', async () => {
    const { cloud, a, b } = await world();
    // Chosen before settings had stamps.
    a.stores.appearance.getState().setMapTilt(false);
    a.stores.local.getState().reset();
    tick();
    b.stores.routes.getState().set({ avoidFerries: true });
    a.scan(); b.scan();
    await all(cloud, a, b, a);
    for (const p of [a, b]) expect([p.stores.appearance.getState().mapTilt, p.stores.routes.getState().avoidFerries]).toEqual([false, true]);
    tick(); a.stores.region.getState().setUnit('mi');
    tick(); b.stores.region.getState().setUnit('km'); b.stores.alarms.getState().set({ key: 'trip:t1', kind: 'trip', refId: 't1', leadMin: 30, goal: 'sunrise' as never });
    a.scan(); b.scan();
    await all(cloud, a, b, a);
    for (const p of [a, b]) expect(p.stores.region.getState().unit).toBe('km');
    expect(a.stores.alarms.getState().settings['trip:t1']?.leadMin).toBe(30);
    // Switched off, and put back to the default: both are changes and travel.
    tick(); a.stores.alarms.getState().remove('trip:t1'); a.stores.routes.getState().set({ avoidFerries: false }); a.scan();
    await all(cloud, a, b, a);
    expect(b.stores.alarms.getState().settings).toEqual({});
    expect(b.stores.routes.getState().avoidFerries).toBe(false);
    expect(a.view()).toEqual(b.view());
    expect([a.v2.dirty, b.v2.dirty]).toEqual([{}, {}]);
  });

  it('keeps settings and fields a newer app sent', async () => {
    const { cloud, a, b } = await world();
    a.binding('settings').apply([{ type: 'put', id: 'settings', updatedAt: 1, data: { fields: { 'region.unit': { at: 5, v: 'furlong' }, 'notifications.newThing': { at: 5, v: 'soft' } }, theme: 'x' } }]);
    a.binding('journal_title').apply([{ type: 'put', id: '7', updatedAt: 1, data: { title: 'T', colour: 'red' } }]);
    a.binding('badges').apply([{ type: 'put', id: 'badges', updatedAt: 1, data: { held: { x: 1 }, services: 0, streak: 3 } }]);
    a.scan();
    await all(cloud, a, b);
    expect(b.view()).toEqual(a.view());
    expect(b.view()['settings:settings']).toEqual({ fields: { 'region.unit': { at: 5, v: 'furlong' }, 'notifications.newThing': { at: 5, v: 'soft' } }, theme: 'x' });
    expect(b.stores.region.getState().unit).toBeNull();
    // Choosing it here replaces what could not be held.
    tick(); b.stores.region.getState().setUnit('mi'); b.scan();
    await all(cloud, b, a);
    expect(a.stores.region.getState().unit).toBe('mi');
  });

  it('saved places: saved, renamed and removed on one phone, the same on the other', async () => {
    const { cloud, a, b } = await world();
    const saved = (p: Phone) => p.stores.saved;
    tick(); expect(saved(a).getState().save({ name: 'Coords', lat: 12.3, lng: 76.6 })).toBe(true);
    tick(); saved(a).getState().save({ name: 'Nandi', detail: 'Chikkaballapur', lat: 13.37, lng: 77.68 });
    a.scan();
    await all(cloud, a, b);
    expect(b.binding('saved_place').list().map((x) => x.data.name).sort()).toEqual(['Coords', 'Nandi']);
    const id = a.binding('saved_place').list().find((x) => x.data.name === 'Coords')!.id;
    tick(); saved(a).getState().save({ id, name: "Ravi's farm", lat: 12.3, lng: 76.6 }); a.scan();
    await all(cloud, a, b);
    expect(b.binding('saved_place').get(id)?.data.name).toBe("Ravi's farm");
    tick(); saved(b).getState().remove(id); b.scan();
    await all(cloud, b, a);
    for (const p of [a, b]) expect(p.binding('saved_place').list().map((x) => x.data.name)).toEqual(['Nandi']);
  });

  it('keeps one primary contact: the latest choice, on both phones', async () => {
    const { cloud, a, b } = await world();
    for (const name of ['Ma', 'Pa', 'Sis']) { tick(); a.stores.profile.getState().addContact({ name, phone: name, relation: '' }); }
    a.scan();
    await all(cloud, a, b);
    const id = (name: string) => a.stores.profile.getState().contacts.find((c) => c.name === name)!.id;
    tick(); a.stores.profile.getState().makePrimary(id('Pa')); a.scan();
    tick(); b.stores.profile.getState().makePrimary(id('Sis')); b.scan();
    await all(cloud, a, b, a, b, a);
    for (const p of [a, b]) expect(p.stores.profile.getState().contacts.filter((c) => c.primary).map((c) => c.name)).toEqual(['Sis']);
    expect(a.view()).toEqual(b.view());
  });

  it('never deletes journal files, nor forgets the name of one the other copy lacks', async () => {
    const { cloud, a, b } = await world();
    a.stores.journal.getState().add({ id: 'j1', rideKey: 1, at: 1, kind: 'photo' });
    a.stores.journal.getState().add({ id: 'j2', rideKey: 1, at: 2, kind: 'voice' });
    a.scan();
    await all(cloud, a, b);
    // A phone that uploaded the file names it; the other edits its caption without knowing the name.
    tick(); b.stores.journal.getState().patch('j1', { text: 'caption' }); b.scan();
    tick(); a.stores.journal.setState((s) => ({ entries: s.entries.map((e) => (e.id === 'j1' ? { ...e, mediaBlob: BLOB } : e)) }));
    await all(cloud, b);
    a.binding('journal_entry').apply([{ type: 'put', id: 'j1', updatedAt: clock.t, data: b.binding('journal_entry').get('j1')!.data }]);
    expect(a.binding('journal_entry').get('j1')!.data).toMatchObject({ text: 'caption', mediaBlob: BLOB });
    a.scan();
    await all(cloud, a, b);
    expect(b.binding('journal_entry').get('j1')!.data.mediaBlob).toBe(BLOB);
    expect(cloud.server.items().find((r) => r.blobs.includes(BLOB))).toBeDefined();
    tick(); b.stores.journal.setState((s) => ({ entries: s.entries.filter((e) => e.id !== 'j2') })); b.scan();
    await all(cloud, b, a);
    expect(a.stores.journal.getState().entries.map((e) => e.id)).toEqual(['j1']);
    expect(m.removed).toEqual([]);
  });

  it('sends back a file name the server copy dropped', async () => {
    const { cloud, a, b } = await world();
    a.stores.profile.setState({ photos: [{ id: 'p1', docKind: 'rc', width: 1, height: 1, addedAt: 1, mediaBlob: BLOB } as never] });
    a.scan();
    await all(cloud, a, b);
    // An app that rewrote the record without the field.
    const { sealRecord } = await import('@/lib/syncCrypto');
    const row = cloud.server.items()[0]!;
    const sealed = await sealRecord(a.keys, 'document', { localId: 'p1', v: 1, updatedAt: clock.t, data: { docKind: 'rc', width: 2, height: 1, addedAt: 1 } });
    cloud.server.sync({ deviceId: 'phone-other000', keyId: KEY.keyId, since: 0, limit: 10, push: [{ c: 'document', id: sealed.id, v: 1, baseSeq: row.seq, enc: sealed.enc, blobs: [] }] } as never);
    await all(cloud, a, b);
    expect(cloud.server.items()[0]!.blobs).toEqual([BLOB]);
    expect(b.binding('document').get('p1')!.data).toMatchObject({ width: 2, mediaBlob: BLOB });
  });

  it('tells the edit watcher about synced changes only', async () => {
    const { a } = await world();
    const edited = vi.fn();
    const off = a.bound.watchSynced(edited);
    a.stores.notifications.getState().setScheduled([]);
    a.stores.appearance.getState().setHaptics(false);
    expect(edited).not.toHaveBeenCalled();
    a.stores.notifications.getState().setPref('trips', false);
    a.stores.fuel.getState().save(40, 100);
    expect(edited).toHaveBeenCalledTimes(2);
    off();
  });

  it('move a plaintext rider over with nothing sent twice or forked', async () => {
    const cloud = createCloud(clock);
    const a = await createPhone('phone-aaaaaaaa');
    const b = await createPhone('phone-bbbbbbbb');
    fill(a);
    a.set({ enabled: true }); b.set({ enabled: true });
    tick(); await a.legacy(cloud); await b.legacy(cloud);
    tick(); a.start();
    expect(await a.migrate(cloud)).toBe('done');
    b.unlock();
    await all(cloud, b, a, b);
    expect(b.stores.rides.getState().rides.map((r) => r.id)).toEqual(['r1']);
    expect(stableStringify(b.view())).toBe(stableStringify(a.view()));
    expect(b.v2.dirty).toEqual({});
  });
});

describe('removals the rider made', () => {
  it('are believed from every store action, down to an empty list', async () => {
    const { cloud, a, b } = await world();
    const s = a.stores;
    for (const name of ['One', 'Two']) { tick(); s.profile.getState().addContact({ name, phone: '1', relation: 'friend' }); }
    for (const id of ['r1', 'r2']) s.rides.getState().addRide({ name: id, startedAt: id === 'r1' ? 1000 : 2000, durationSec: 60, distanceKm: 1, maxKmh: 1, points: points(3), waypoints: [] }, id);
    const trip = s.trips.getState().create({ name: 'Coast' });
    s.trips.getState().addTodos(trip, ['a', 'b', 'c', 'd', 'e', 'f']);
    for (const id of ['p1', 'p2']) s.profile.getState().addPhoto({ id, docKind: 'licence', addedAt: 1 } as never);
    for (const id of ['n1', 'n2']) s.journal.getState().add({ id, kind: 'note', rideKey: 1000, at: 1, text: id } as never);
    s.journal.getState().rename(1000, 'A'); s.journal.getState().rename(2000, 'B');
    await all(cloud, a, b);
    const count = (p: Phone) => ['contact', 'ride', 'trip', 'todo', 'document', 'journal_entry', 'journal_title'].map((c) => p.binding(c).list().length);
    expect(count(b)).toEqual([2, 2, 1, 6, 2, 2, 2]);
    tick();
    for (const c of s.profile.getState().contacts) s.profile.getState().removeContact(c.id);
    for (const id of ['p1', 'p2']) s.profile.getState().removePhoto(id);
    s.trips.getState().remove(trip);
    for (const id of ['r1', 'r2']) s.rides.getState().removeRide(id);
    s.journal.getState().removeForRide(1000); s.journal.getState().rename(2000, ' ');
    await all(cloud, a, b, a);
    for (const p of [a, b]) expect(count(p)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(a.v2.held).toBe(0);
    // Nothing another phone's sync removed is noted here as the rider's own doing.
    expect(b.stores.local.getState().removed).toEqual({});
  });

  it('are noted for to-dos removed one at a time', async () => {
    const { cloud, a, b } = await world();
    for (const title of ['One', 'Two']) { tick(); a.stores.todos.getState().add({ title, category: 'service', kind: 'date' }); }
    await all(cloud, a, b);
    tick();
    for (const t of a.stores.todos.getState().todos) a.stores.todos.getState().remove(t.id);
    await all(cloud, a, b);
    expect(b.binding('todo').list()).toEqual([]);
  });

  it('vouch for nothing else: a list that failed to load comes back', async () => {
    const { cloud, a, b } = await world();
    for (const name of ['One', 'Two', 'Three']) { tick(); a.stores.profile.getState().addContact({ name, phone: '1', relation: 'friend' }); }
    await all(cloud, a, b);
    tick();
    a.stores.profile.getState().removeContact(a.stores.profile.getState().contacts[0]!.id);
    a.stores.profile.setState({ contacts: [] });
    await all(cloud, a, b, a);
    for (const p of [a, b]) expect(p.binding('contact').list().map((x) => x.data.name).sort()).toEqual(['Three', 'Two']);
  });
});
