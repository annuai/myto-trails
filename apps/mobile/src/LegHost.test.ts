import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  notifyNow: vi.fn(async (_n: { id: string; title: string; body: string; route: string }) => {}),
  dismiss: vi.fn(async (_id: string) => {}),
  mem: new Map<string, string>(),
}));
vi.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) } }));
vi.mock('expo-router', () => ({ usePathname: () => '/' }));
vi.mock('expo-location', () => ({ Accuracy: { Balanced: 3, High: 4, BestForNavigation: 6 } }));
vi.mock('@/lib/notifier', () => ({ notifier: { notifyNow: h.notifyNow, dismiss: h.dismiss } }));
vi.mock('@/features/ride/sayAloud', () => ({ sayAloud: () => {} }));
vi.mock('@/lib/legDirections', () => ({ cacheDay: async () => {}, cacheLeg: async () => {} }));
vi.mock('@/store/persist', async () => {
  const { createJSONStorage } = await import('zustand/middleware');
  return { storage: createJSONStorage(() => ({ getItem: (k: string) => h.mem.get(k) ?? null, setItem: (k: string, v: string) => { h.mem.set(k, v); }, removeItem: (k: string) => { h.mem.delete(k); } })) };
});
const mk = vi.hoisted(() => async <T extends object>(init: T) => (await import('zustand')).create<T>(() => init));
vi.mock('@/store/recorder', async () => {
  const { createRecorder } = await import('@/store/recorderCore');
  const { createMemoryJournal } = await import('@/lib/journal');
  return { useRecorder: createRecorder(createMemoryJournal()) };
});
vi.mock('@/store/motion', async () => ({ useMotion: await mk({ stopped: false, activity: 'unknown' }) }));
vi.mock('@/store/location', async () => ({ useLocation: await mk<{ fix?: unknown }>({}) }));
vi.mock('@/store/trips', async () => ({ useTrips: await mk({ trips: [] as unknown[] }) }));
vi.mock('@/store/rides', async () => ({ useRides: await mk({ rides: [] as unknown[] }) }));

import { useGuideTarget } from '@/store/guideTarget';
import { useLegs, legView, LEG_PENDING_MS } from '@/store/legs';
import { useRecorder as rec } from '@/store/recorder';
import { useRides } from '@/store/rides';
import { useTrips } from '@/store/trips';
import { watchLegs } from './LegHost';

const S = 1000;
const M = 1 / 111_320;
const at = (m: number) => ({ lat: 13 + m * M, lng: 77.6 });
type Stop = { id: string; name: string; kind: 'other'; point: { lat: number; lng: number }; via?: boolean; line?: unknown };
const stop = (id: string, name: string, m: number, extra: Partial<Stop> = {}): Stop => ({ id, name, kind: 'other', point: at(m), ...extra });
const HOME = stop('a', 'Bengaluru', 0), COORG = stop('b', 'Coorg', 5000), MADIKERI = stop('c', 'Madikeri', 10_000);
const day = (...stops: Stop[]) => useTrips.setState({ trips: [{ id: 't', days: [{ id: 'd', stops }] }] } as never);

let front = true;
let watch: ReturnType<typeof watchLegs>;
let here = 0;
/** One fix `sec` seconds later, at `m` metres north. */
async function fix(m: number, sec = 5) {
  vi.advanceTimersByTime(sec * S);
  const speed = Math.abs(m - here) / sec;
  here = m;
  await rec.getState().ingest({ ...at(m), t: Date.now(), speed, acc: 5 });
}
/** Rides to `to` metres at 20 m/s. */
async function ride(to: number) { while (here !== to) await fix(here + Math.sign(to - here) * Math.min(100, Math.abs(to - here))); }
/** Stands where it is, a fix every 5 s. */
async function stand(sec: number) { for (let i = 0; i < sec; i += 5) await fix(here); }
const wait = (sec: number) => { vi.advanceTimersByTime(sec * S); watch.run(); };
const pause = async () => { await rec.getState().pause(); };
const resume = async () => { await rec.getState().resume(); };
const legs = () => useLegs.getState();
const marks = () => rec.getState().waypoints.map((w) => [w.stopId, w.leg]);
async function begin() {
  legs().start({ tripId: 't', dayId: 'd' });
  await rec.getState().start('gps');
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
  vi.clearAllMocks();
  h.mem.clear();
  front = true; here = 0;
  await rec.getState().discardRecovered();
  rec.getState().reset();
  useRides.setState({ rides: [] } as never);
  legs().clear();
  useGuideTarget.getState().clear();
  day(HOME, COORG, MADIKERI);
  watch = watchLegs({ now: Date.now, inFront: () => front });
});
afterEach(() => { watch.stop(); vi.useRealTimers(); });

/** From home to a stop at Coorg, home already counted and the first question answered by riding. */
async function toCoorg() {
  await begin();
  await fix(0);
  await ride(5000);
}

describe('LegHost', () => {
  it('counts the starting place at once and guides to the next after 10 s of riding', async () => {
    await begin();
    await fix(0);
    expect(marks()).toEqual([['a', 'arrived']]);
    expect(legs().prompt).toMatchObject({ kind: 'waiting', stopId: 'b' });
    await fix(100);
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'b' });
    expect(legs().currentId).toBeNull();
    await ride(400);
    expect(legs().currentId).toBe('b');
    expect(legs().prompt.kind).toBe('idle');
  });

  it('a pause at a destination, then resume, asks "Off to X?" and counts only once riding', async () => {
    await toCoorg();
    await pause();
    expect(marks()).toContainEqual(['b', 'arrived']);
    expect(legs().prompt).toMatchObject({ kind: 'waiting', stopId: 'c' });
    vi.advanceTimersByTime(20 * 60 * S);
    await resume();
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'c', deadline: null });
    wait(60);
    expect(legs().currentId).toBeNull();
    await ride(5200);
    expect(legs().prompt).toMatchObject({ kind: 'offTo', deadline: expect.any(Number) });
    await ride(5500);
    expect(legs().currentId).toBe('c');
  });

  it('a ride that resumes itself already moving starts the 10 s count', async () => {
    await toCoorg();
    await pause();
    // Auto-pause resumes on the screen's own GPS: the recorder hears its first fix just after.
    vi.advanceTimersByTime(60 * S);
    await resume();
    await fix(5100);
    await fix(5200);
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'c', deadline: expect.any(Number) });
  });

  it('a pause a little way off, with the phone locked throughout, counts as arriving when resumed', async () => {
    await begin();
    await fix(0);
    await ride(4800);
    await pause();
    expect(marks()).not.toContainEqual(['b', 'arrived']);
    vi.advanceTimersByTime(10 * 60 * S);
    await resume();
    expect(marks()).toContainEqual(['b', 'arrived']);
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'c' });
  });

  it('asks again after "not now" only after another break', async () => {
    await toCoorg();
    await pause();
    await resume();
    legs().answer('notNow');
    await stand(20);
    await ride(5600);
    expect(legs().prompt.kind).toBe('idle');
    expect(legs().currentId).toBeNull();
    await pause();
    await resume();
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'c' });
  });

  it('"Another place" goes to the chosen one, and the skipped one is offered later', async () => {
    day(HOME, COORG, MADIKERI, stop('e', 'Wayanad', 20_000));
    await toCoorg();
    await pause();
    await resume();
    legs().answer('another');
    legs().pick('e');
    expect(legs().currentId).toBe('e');
    expect(legView().ahead.map((s) => s.id)).toEqual(['c', 'e']);
  });

  it('riding past asks to skip, skips unanswered, and Undo brings the place back', async () => {
    await begin();
    await fix(0);
    await ride(5850);
    expect(legs().prompt).toMatchObject({ kind: 'skip', stopId: 'b' });
    await ride(6200);
    expect(marks()).toContainEqual(['b', 'skipped']);
    expect(legs().currentId).toBe('c');
    expect(legs().prompt).toMatchObject({ kind: 'undo', stopId: 'b' });
    legs().answer('undo');
    expect(marks().at(-1)).toEqual(['b', 'reopened']);
    expect(legs().currentId).toBe('b');
  });

  it('ticks off a pass-through place on the way without asking', async () => {
    day(HOME, stop('v', 'Mysuru', 2000, { via: true }), COORG);
    await begin();
    await fix(0);
    await ride(2000);
    expect(marks()).toContainEqual(['v', 'arrived']);
    expect(legs().currentId).toBe('b');
    expect(legView().leg?.via).toEqual([]);
  });

  it('asks to show the line at a trail start, and offers the next place when the line is done', async () => {
    day(HOME, stop('b', 'Trail', 5000, { line: { kind: 'gpx', points: [], distanceKm: 1 } }), MADIKERI);
    await begin();
    await fix(0);
    await ride(5000);
    expect(legs().prompt).toMatchObject({ kind: 'showLine', stopId: 'b' });
    legs().answer('yes');
    expect(legs().lineShown).toBe('b');
    await pause();
    await resume();
    expect(legs().prompt.kind).toBe('idle');
    legs().lineDone();
    expect(legs().lineShown).toBeNull();
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'c' });
  });

  it('keeps the leg across a restart of the app, with no countdown carried over', async () => {
    await toCoorg();
    await pause();
    await resume();
    await ride(5200);
    expect(legs().prompt).toMatchObject({ kind: 'offTo', deadline: expect.any(Number) });
    watch.stop();
    await useLegs.persist.rehydrate();
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'c', deadline: null });
    watch = watchLegs({ now: Date.now, inFront: () => front });
    expect(legs().rideKey).toBe(rec.getState().startedAt);
    await ride(5500);
    expect(legs().currentId).toBe('c');
  });

  it('after a restart with no current leg, asks again', async () => {
    await toCoorg();
    await pause();
    await resume();
    legs().answer('notNow');
    watch.stop();
    await useLegs.persist.rehydrate();
    watch = watchLegs({ now: Date.now, inFront: () => front });
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'c' });
  });

  it('is cleared when the ride ends, and a second ride that day starts at the first place still to reach', async () => {
    await toCoorg();
    await pause();
    useRides.setState({ rides: [{ startedAt: rec.getState().startedAt, waypoints: rec.getState().waypoints }] } as never);
    await rec.getState().discardRecovered();
    rec.getState().reset();
    expect(legs().plan).toBeNull();
    vi.advanceTimersByTime(60 * 60 * S);
    await begin();
    expect(legs().currentId).toBe('c');
  });

  it('forgets a day chosen long before the ride that follows', async () => {
    legs().start({ tripId: 't', dayId: 'd' });
    vi.advanceTimersByTime(LEG_PENDING_MS + S);
    await rec.getState().start('gps');
    expect(legs().plan).toBeNull();
  });

  it('drops a place removed from the day during the ride and offers the next', async () => {
    await begin();
    await fix(0);
    await ride(600);
    expect(legs().currentId).toBe('b');
    day(HOME, MADIKERI);
    await fix(700);
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'c' });
  });

  it('notifies only when the app is not in front, and takes the notification away once answered', async () => {
    await toCoorg();
    await pause();
    await resume();
    expect(h.notifyNow).not.toHaveBeenCalled();
    legs().answer('notNow');
    front = false;
    await pause();
    await resume();
    expect(h.notifyNow).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'leg-prompt', title: 'Off to Madikeri?', route: '/ride/live' }));
    await ride(5200);
    expect(h.notifyNow).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Off to Madikeri in 10 s' }));
    await ride(5500);
    expect(h.dismiss).toHaveBeenCalledWith('leg-prompt');
  });

  it('"Stop guiding" drops the leg, and picking a place starts it again', async () => {
    await begin();
    await fix(0);
    await ride(600);
    legs().stopLeg();
    await ride(800);
    expect(legs().currentId).toBeNull();
    expect(legs().prompt.kind).toBe('idle');
    legs().pick('b');
    expect(legs().currentId).toBe('b');
  });

  // A pass-through place only steers the road.
  it('goes on to a pass-through place after the last destination without asking', async () => {
    day(HOME, COORG, stop('v', 'Ghat road', 8000, { via: true }));
    await toCoorg();
    await pause();
    await resume();
    expect(legs().prompt.kind).toBe('idle');
    expect(legs().currentId).toBe('v');
    legs().stopLeg();
    await pause();
    await resume();
    expect(legs().currentId).toBeNull();
    expect(legs().prompt.kind).toBe('idle');
  });

  for (const [what, set, end] of [
    ['a chosen place', () => useGuideTarget.getState().set({ lat: 13, lng: 77 }), () => useGuideTarget.getState().clear()],
    ['a rescue', () => useGuideTarget.getState().startRescue({ riderId: 'r', name: 'Asha', startStatus: 'help' as never }), () => useGuideTarget.getState().endRescue()],
  ] as const) {
    it(`judges nothing while guided to ${what}`, async () => {
      await begin();
      await fix(0);
      await ride(600);
      set();
      await ride(6500);
      expect(legs().prompt.kind).toBe('idle');
      expect(marks()).toEqual([['a', 'arrived']]);
      end();
      await ride(7000);
      expect(legs().prompt.kind).toBe('idle');
      expect(legs().currentId).toBe('b');
    });
  }

  it('does not skip a place on a countdown left over from before a detour', async () => {
    await begin();
    await fix(0);
    await ride(5850);
    expect(legs().prompt).toMatchObject({ kind: 'skip' });
    useGuideTarget.getState().set({ lat: 13, lng: 77 });
    wait(60);
    useGuideTarget.getState().clear();
    await ride(6300);
    expect(marks()).not.toContainEqual(['b', 'skipped']);
    expect(legs().currentId).toBe('b');
  });

  it('notifies of a question left on a screen the rider has since left, before it answers itself', async () => {
    await begin();
    await fix(0);
    await ride(5850);
    expect(legs().prompt).toMatchObject({ kind: 'skip' });
    expect(h.notifyNow).not.toHaveBeenCalled();
    front = false;
    wait(11);
    expect(h.notifyNow.mock.calls[0]![0]).toMatchObject({ title: 'Skip Coorg?' });
    expect(marks()).toContainEqual(['b', 'skipped']);
  });

  const TRACK = stop('g', 'Track', 2000, { line: { kind: 'gpx', points: [], distanceKm: 1 } });
  /** On the way to Coorg, then a track imported for the ride. */
  async function importTrack() {
    await begin();
    await fix(0);
    await ride(600);
    legs().start({ adhoc: [TRACK as never], back: { tripId: 't', dayId: 'd' } });
  }

  it('returns to the day when an imported track is finished', async () => {
    await importTrack();
    await ride(2000);
    legs().answer('yes');
    legs().lineDone();
    expect(legs().plan).toEqual({ tripId: 't', dayId: 'd' });
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'b' });
  });

  it('returns to the day when the track is declined at its start', async () => {
    await importTrack();
    await ride(2000);
    legs().answer('no');
    watch.run();
    expect(legs().plan).toEqual({ tripId: 't', dayId: 'd' });
  });

  it('"Stop guiding" on an imported track gives the day back without riding on by itself', async () => {
    await importTrack();
    legs().stopLeg();
    await ride(1000);
    expect(legs().plan).toEqual({ tripId: 't', dayId: 'd' });
    expect(legs().currentId).toBeNull();
  });

  it('counts a trail with no start as ridden at its end, and moves on', async () => {
    const bare = { id: 'x', name: 'Loop', kind: 'other', line: { kind: 'trail', slug: 'l' } };
    day(bare as never, COORG);
    await begin();
    await fix(0);
    legs().stopLeg();
    legs().trailRidden('x');
    expect(marks()).toContainEqual(['x', 'arrived']);
    expect(legs().prompt).toMatchObject({ kind: 'offTo', stopId: 'b' });
  });
});
