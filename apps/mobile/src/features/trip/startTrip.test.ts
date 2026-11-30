import { beforeEach, describe, expect, it, vi } from 'vitest';

const w = vi.hoisted(() => ({
  legs: { plan: null as unknown, currentId: null as string | null, prompt: { kind: 'idle' }, start: vi.fn(), clear: vi.fn(), lineDone: vi.fn(), pick: vi.fn(), backToDay: vi.fn(() => false) },
  trails: { nextTrip: { slug: 't' } as { slug: string } | undefined, cancelPlan: vi.fn() },
  draft: { setTrack: vi.fn(), setPicked: vi.fn() },
  rec: { status: 'idle', meters: 0 },
  trips: [] as { id: string; days: { id: string; stops: unknown[] }[] }[],
  offline: undefined as { lat: number; lng: number } | undefined,
  load: vi.fn(),
}));
vi.mock('@/store/legs', () => ({ useLegs: { getState: () => w.legs }, legView: () => ({ progress: {} }) }));
vi.mock('@/store/trails', () => ({ useTrailStore: { getState: () => w.trails, setState: () => {} } }));
vi.mock('@/store/trips', () => ({ useTrips: { getState: () => ({
  trips: w.trips, start: () => {},
  setDay: (_t: string, dayId: string, patch: object) => { w.trips = w.trips.map((t) => ({ ...t, days: t.days.map((d) => (d.id === dayId ? { ...d, ...patch } : d)) })); },
}) } }));
vi.mock('@/lib/tripPlan', () => ({ dayIndexOn: () => 0, dayTrail: () => undefined }));
vi.mock('@/store/rideDraft', () => ({ useRideDraft: { getState: () => w.draft } }));
vi.mock('@/store/recorder', () => ({ useRecorder: { getState: () => w.rec } }));
vi.mock('@/lib/legDirections', () => ({ cacheDay: vi.fn() }));
vi.mock('@/lib/tripMigrate.run', () => ({ offlineTrailPoint: () => w.offline }));
vi.mock('@/api/client', () => ({ api: w.load }));

import { chooseTrack, rideLoneTrail, startTodaysRide, stopFollowing } from './startTrip';

const trail = { slug: 't', name: 'Loop', status: 'good' as const, statusLabel: 'Open' };
const point = { lat: 12, lng: 77 };
const flush = () => new Promise((r) => setTimeout(r, 0));
const startedWith = () => (w.legs.start.mock.calls[0]![0] as { adhoc: unknown[] }).adhoc;

describe('a lone trail', () => {
  beforeEach(() => { vi.clearAllMocks(); w.legs.plan = null; w.offline = undefined; w.rec.status = 'idle'; w.rec.meters = 0; w.trails.nextTrip = { slug: 't' }; });

  it('is ridden as one place at its start, carrying the trail', () => {
    rideLoneTrail(trail, point);
    expect(startedWith()).toEqual([expect.objectContaining({ name: 'Loop', point, line: expect.objectContaining({ kind: 'trail', slug: 't' }) })]);
  });
  it('takes its start from the offline copy', () => {
    w.offline = point;
    rideLoneTrail(trail);
    expect(startedWith()).toEqual([expect.objectContaining({ point })]);
  });
  // Without a start there is no leg; the ride screen then follows the planned trail, so nothing older may be left to take over.
  it('drops earlier legs and asks the website when the start is not on the phone', async () => {
    w.load.mockResolvedValue({ route: { startPoint: point }, startPoint: point });
    rideLoneTrail(trail);
    expect(w.legs.clear).toHaveBeenCalled();
    expect(w.load).toHaveBeenCalledWith('/trails/t');
    await flush();
  });
  it('does not bind a start that arrives once the ride is well under way', async () => {
    w.load.mockResolvedValue({ location: { lat: 12, lon: 77 } });
    rideLoneTrail(trail);
    w.rec.status = 'running'; w.rec.meters = 5000;
    await flush();
    expect(w.legs.start).not.toHaveBeenCalled();
  });
  it('binds a start that arrives as the ride begins', async () => {
    w.load.mockResolvedValue({ location: { lat: 12, lon: 77 } });
    rideLoneTrail(trail);
    w.rec.status = 'running'; w.rec.meters = 20;
    await flush();
    expect(w.legs.start).toHaveBeenCalled();
  });
  it('ignores a start that arrives after the rider chose something else', async () => {
    let answer: (v: unknown) => void = () => {};
    w.load.mockReturnValue(new Promise((r) => { answer = r; }));
    rideLoneTrail(trail);
    w.trails.nextTrip = undefined;
    answer({ startPoint: { lat: 12, lon: 77 } });
    await flush();
    expect(w.legs.start).not.toHaveBeenCalled();
  });
});

describe('an imported track', () => {
  const track = { id: 'g', name: 'Track', kind: 'other' as const, point, line: { kind: 'gpx' as const, points: [[12, 77]] as [number, number][], distanceKm: 1 } };
  beforeEach(() => { vi.clearAllMocks(); w.legs.plan = null; w.rec.status = 'idle'; });

  // Chosen long before Start, a pending plan would be dropped as stale: it waits on the page until the ride begins.
  it('waits on the ride page until the ride starts', () => {
    chooseTrack(track);
    expect(w.draft.setTrack).toHaveBeenCalledWith(track);
    expect(w.draft.setPicked).toHaveBeenCalledWith('track');
    expect(w.legs.start).not.toHaveBeenCalled();
    expect(w.trails.cancelPlan).toHaveBeenCalled();
  });
  it('is followed at once on a ride already recording', () => {
    w.rec.status = 'running';
    chooseTrack(track);
    expect(w.legs.start).toHaveBeenCalledWith({ adhoc: [track] });
  });
  it('stops following: a ride of its own is dropped, a trip day keeps its places', () => {
    w.rec.status = 'running';
    w.legs.plan = { adhoc: [track] };
    stopFollowing();
    expect(w.legs.clear).toHaveBeenCalled();
    vi.clearAllMocks();
    w.legs.plan = { tripId: 'a', dayId: 'b' };
    stopFollowing();
    expect(w.legs.clear).not.toHaveBeenCalled();
    expect(w.legs.lineDone).toHaveBeenCalled();
  });
});

describe('a trip day with a trail that has no start yet', () => {
  const bare = { id: 'x', name: 'Loop', kind: 'other', line: { kind: 'trail', slug: 't' } };
  const place = { id: 'c', name: 'Coorg', kind: 'other', point };
  const stops = () => w.trips[0]!.days[0]!.stops as { id: string; point?: unknown }[];
  const go = () => startTodaysRide('a', { push: () => {} });
  beforeEach(() => { vi.clearAllMocks(); Object.assign(w.legs, { plan: null, currentId: null }); w.offline = undefined; w.rec.status = 'idle'; w.rec.meters = 0; w.trails.nextTrip = { slug: 't' }; w.trips = [{ id: 'a', days: [{ id: 'd', stops: [bare, place] }] }]; });

  it('gets its start from the offline copy before the legs begin', () => {
    w.offline = point;
    go();
    expect(stops()[0]!.point).toEqual(point);
    expect(w.legs.start).toHaveBeenCalledWith({ tripId: 'a', dayId: 'd' });
  });
  it('gets it from the website after starting, and leads the legs there', async () => {
    w.load.mockResolvedValue({ location: { lat: 12, lon: 77 } });
    go();
    Object.assign(w.legs, { plan: { tripId: 'a', dayId: 'd' }, currentId: 'c' });
    w.rec.status = 'running';
    await flush();
    expect(stops()[0]!.point).toEqual(point);
    expect(w.legs.pick).toHaveBeenCalledWith('x');
  });
  // [Home, trail]: home counts at the first fix, and with the trail unplaced there was nowhere left to head.
  it('leads to it when the ride was heading nowhere yet', async () => {
    w.load.mockResolvedValue({ location: { lat: 12, lon: 77 } });
    go();
    Object.assign(w.legs, { plan: { tripId: 'a', dayId: 'd' }, currentId: null });
    w.rec.status = 'running';
    await flush();
    expect(w.legs.pick).toHaveBeenCalledWith('x');
  });
  it('does not turn a ride well under way', async () => {
    w.load.mockResolvedValue({ location: { lat: 12, lon: 77 } });
    go();
    Object.assign(w.legs, { plan: { tripId: 'a', dayId: 'd' }, currentId: 'c' });
    w.rec.status = 'running'; w.rec.meters = 5000;
    await flush();
    expect(stops()[0]!.point).toEqual(point);
    expect(w.legs.pick).not.toHaveBeenCalled();
  });
  it('starts the legs late when it was the only place', async () => {
    w.trips[0]!.days[0]!.stops = [bare];
    w.load.mockResolvedValue({ location: { lat: 12, lon: 77 } });
    go();
    expect(w.legs.start).not.toHaveBeenCalled();
    await flush();
    expect(w.legs.start).toHaveBeenCalledWith({ tripId: 'a', dayId: 'd' });
  });
});

describe('a track imported on a trip day', () => {
  const track = { id: 'g', name: 'Track', kind: 'other' as const };
  const dayPlan = { tripId: 'a', dayId: 'b' };
  beforeEach(() => { vi.clearAllMocks(); w.rec.status = 'running'; });

  it('remembers the day it replaces, also when a second track replaces the first', () => {
    w.legs.plan = dayPlan;
    chooseTrack(track);
    expect(w.legs.start).toHaveBeenLastCalledWith({ adhoc: [track], back: dayPlan });
    w.legs.plan = { adhoc: [track], back: dayPlan };
    chooseTrack(track);
    expect(w.legs.start).toHaveBeenLastCalledWith({ adhoc: [track], back: dayPlan });
  });
  it('"Stop following" returns to the day instead of clearing', () => {
    w.legs.plan = { adhoc: [track], back: dayPlan };
    w.legs.backToDay.mockReturnValueOnce(true);
    stopFollowing();
    expect(w.legs.backToDay).toHaveBeenCalled();
    expect(w.legs.clear).not.toHaveBeenCalled();
  });
});
