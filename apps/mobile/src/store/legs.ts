// The legs of the ride being recorded: which day it rides, where it is heading and what the rider is being asked.
// The rules are in lib/legs (pure); src/LegHost feeds them. The live screen reads this and sends the answers.

import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  ahead, dayProgress, dayWaypoints, holdPrompt, legTo, legWaypoint, nextStop, restoreArrival, restorePrompt, startArrival, stepLegPrompt,
  type ArrivalState, type DayProgress, type Leg, type LegAnswer, type LegEvent, type LegPrompt,
} from '@/lib/legs';
import { WALK_MAX_KMH } from '@/lib/motionFusion';
import { WAKE_KMH } from '@/lib/recordingProfile';
import type { TripStop } from '@/lib/tripStops';
import { useLocation } from './location';
import { useMotion } from './motion';
import { storage } from './persist';
import { useRecorder } from './recorder';
import { useRides } from './rides';
import { useTrips } from './trips';

type DayPlan = { tripId: string; dayId: string };
/**
 * What a ride follows: a day of a trip (read live, so edits count), or places chosen for this ride only. `back` is the trip day those
 * replaced mid-ride, taken up again when they are done or dropped, so an imported track does not lose the rest of the day.
 */
export type LegPlan = DayPlan | { adhoc: TripStop[]; back?: DayPlan };

/** A day chosen this long before recording began belongs to a start that never happened, not to this ride. */
export const LEG_PENDING_MS = 10 * 60_000;
/** A speed older than this says nothing about whether the bike is moving now. */
const FRESH_MS = 10_000;

type Saved = {
  /** The ride these legs belong to (its start time); null from choosing the day until recording begins. */
  rideKey: number | null;
  plan: LegPlan | null;
  pickedAt: number;
  /** The place being ridden to. Null while a question about where to go is open, after "not now", and when the day is done. */
  currentId: string | null;
  /** The place whose trail or GPX line the rider asked to follow. */
  lineShown: string | null;
  prompt: LegPrompt;
  arrival: ArrivalState;
  /** The ride has only just begun with `currentId`. */
  atStart: boolean;
  /** The rider chose "Stop guiding": nothing starts by itself until they say where to (a question may still be asked). */
  held: boolean;
};
const blank: Saved = { rideKey: null, plan: null, pickedAt: 0, currentId: null, lineShown: null, prompt: { kind: 'idle' }, arrival: startArrival, atStart: false, held: false };

type State = Saved & {
  /** Read back from the phone after the app closed, and not yet looked at by the host. */
  restored: boolean;
  /** Chooses what the ride about to be recorded (or being recorded) follows. */
  start: (plan: LegPlan) => void;
  /** Ties the chosen plan to the ride that is recording, or drops legs that belong to another ride. */
  bind: (rideKey: number) => void;
  /** One event for the questions; what it asks for is carried out. */
  step: (e: LegEvent) => void;
  /** The rider's tap on the card. `another` only opens the list: choose with `pick`. */
  answer: (answer: LegAnswer) => void;
  /** Ride to this place of the day now, whether or not it was reached or skipped before. */
  pick: (stopId: string) => void;
  /** Asks "Off to X?" for the next place, when the ride is heading nowhere. */
  offer: () => void;
  /** The followed line has ended, or the rider stopped following it. */
  lineDone: () => void;
  /** Stops guiding to the current place; it stays on the day. */
  stopLeg: () => void;
  /** Returns to the trip day that places of this ride's own replaced. False when there is none. */
  backToDay: () => boolean;
  /** Sets the question and the approach aside while the screen guides somewhere else, and again as it comes back. */
  hold: () => void;
  /** A day's trail that had no start on the phone was ridden to its end. */
  trailRidden: (stopId: string) => void;
  clear: () => void;
};

/** The places of a plan, in order. None when its trip or day is gone. */
export function planStops(plan: LegPlan | null): TripStop[] {
  if (!plan) return [];
  if ('adhoc' in plan) return plan.adhoc;
  return useTrips.getState().trips.find((t) => t.id === plan.tripId)?.days?.find((d) => d.id === plan.dayId)?.stops ?? [];
}

/** The plan's places and what has happened to each, from the saved rides and the one recording. */
function legDay(plan: LegPlan | null = useLegs.getState().plan): { stops: TripStop[]; progress: DayProgress } {
  const stops = planStops(plan);
  const r = useRecorder.getState();
  const rides = [...useRides.getState().rides, ...(r.status === 'running' ? [{ startedAt: r.startedAt, waypoints: r.waypoints }] : [])];
  return { stops, progress: dayProgress(stops, dayWaypoints(rides)) };
}

/** Where the rider is, and when that was. While paused the recorder keeps no fixes, so a newer one from the screen's own watch is used. */
export function riderFix(): { pos?: { lat: number; lng: number }; posAt?: number; accM?: number } {
  const r = useRecorder.getState();
  const p = r.points[r.points.length - 1];
  const seen = r.paused && r.source === 'gps' ? useLocation.getState().fix : undefined;
  if (seen && seen.t > (p?.t ?? 0)) return { pos: { lat: seen.lat, lng: seen.lng }, posAt: seen.t, accM: seen.accuracy };
  return p ? { pos: { lat: p.lat, lng: p.lng }, posAt: p.t ?? r.lastFixAt, accM: p.acc } : {};
}

/**
 * Whether the bike is moving by the recorded fixes. The motion detector goes quiet with the screen locked and may still say "stopped",
 * so a riding speed outranks it; only walking pace on foot does not count.
 */
export function movingBySpeed(now: number): boolean {
  const r = useRecorder.getState();
  // `moving` is cleared by a pause: until a fix arrives after it, the speed shown is the one from before the pause.
  if (!r.moving || r.fixPoor || !r.lastFixAt || now - r.lastFixAt > FRESH_MS || r.speedKmh < WAKE_KMH) return false;
  return !(useMotion.getState().activity === 'on_foot' && r.speedKmh < WALK_MAX_KMH);
}

/** `riding` as lib/legs means it: recording, not paused and really moving. */
export function ridingNow(now: number): boolean {
  const r = useRecorder.getState();
  return r.status === 'running' && !r.paused && movingBySpeed(now);
}

const samePlan = (a: LegPlan | null, b: LegPlan) => !!a && JSON.stringify(a) === JSON.stringify(b);

/** The legs store. Kept on this phone only: not synced or backed up (day progress travels in the rides' waypoints). */
export const useLegs = create<State>()(
  persist(
    (set, get) => ({
      ...blank, restored: false,
      start: (plan) => {
        const r = useRecorder.getState();
        const running = r.status === 'running';
        // Choosing the day already being ridden must not forget where it is heading.
        if (running && get().rideKey === r.startedAt && samePlan(get().plan, plan)) return;
        set({ ...blank, restored: false, plan, pickedAt: Date.now() });
        if (running) get().bind(r.startedAt);
      },
      bind: (rideKey) => {
        const s = get();
        if (s.rideKey === rideKey || !s.plan) return;
        if (s.rideKey !== null || rideKey - s.pickedAt > LEG_PENDING_MS) { s.clear(); return; }
        // Set before reading the day: the progress read includes the ride now recording.
        const { stops, progress } = legDay(s.plan);
        set({ rideKey, currentId: nextStop(stops, progress)?.target.id ?? null, arrival: startArrival, atStart: true, prompt: { kind: 'idle' }, lineShown: null });
      },
      step: (e) => {
        const s = get();
        const out = stepLegPrompt(s.prompt, e);
        if (out.state === s.prompt && !out.effects.length) return;
        const patch: Partial<Saved> = { prompt: out.state };
        const { stops } = legDay();
        for (const f of out.effects) {
          if (f.type === 'mark') {
            const stop = stops.find((x) => x.id === f.stopId);
            const w = stop && legWaypoint(stop, f.mark, riderFix().pos);
            if (w) void useRecorder.getState().addLegWaypoint(w);
          } else if (f.type === 'showLine') patch.lineShown = f.stopId;
          // A new leg starts from nothing, even to the same place again, or its "already arrived" would silence it.
          else Object.assign(patch, { currentId: f.type === 'go' ? f.stopId : null, arrival: startArrival, atStart: false }, f.type === 'go' ? { lineShown: null, held: false } : {});
        }
        const q = out.state;
        // A pass-through place only steers the road, so it is never asked about: guidance simply carries on to it.
        if ((q.kind === 'waiting' || q.kind === 'offTo') && stops.find((x) => x.id === q.stopId)?.via) {
          Object.assign(patch, { prompt: { kind: 'idle' } }, s.held ? {} : { currentId: q.stopId, arrival: startArrival, atStart: false });
        }
        set(patch);
      },
      answer: (answer) => get().step({ type: 'answer', answer, now: Date.now() }),
      pick: (stopId) => {
        if (useRecorder.getState().status !== 'running') return;
        const { stops, progress } = legDay();
        if (!stops.find((x) => x.id === stopId)?.point) return;
        const done = progress[stopId] === 'arrived' || progress[stopId] === 'skipped';
        get().step({ type: 'pick', stopId, done, now: Date.now() });
      },
      offer: () => {
        const s = get();
        if (s.rideKey === null || s.currentId || s.lineShown) return;
        const { stops, progress } = legDay();
        const next = nextStop(stops, progress);
        const now = Date.now();
        if (next) s.step({ type: 'offer', stopId: next.target.id, riding: ridingNow(now), now });
      },
      lineDone: () => {
        if (!get().lineShown) return;
        set({ lineShown: null });
        if (!get().backToDay()) get().offer();
      },
      stopLeg: () => {
        set({ currentId: null, prompt: { kind: 'idle' }, arrival: startArrival, atStart: false, held: true });
        // Stopping an imported track gives the day back, without asking to ride on at once.
        const plan = get().plan;
        if (plan && 'adhoc' in plan && plan.back) set({ plan: plan.back, lineShown: null });
      },
      backToDay: () => {
        const plan = get().plan;
        if (!plan || !('adhoc' in plan) || !plan.back || get().rideKey === null) return false;
        set({ plan: plan.back, currentId: null, lineShown: null, prompt: { kind: 'idle' }, arrival: startArrival, atStart: false, held: false });
        get().offer();
        return true;
      },
      hold: () => set({ prompt: holdPrompt(get().prompt), arrival: startArrival, atStart: false }),
      trailRidden: (stopId) => {
        const stop = legDay().stops.find((x) => x.id === stopId);
        const w = stop && legWaypoint(stop, 'arrived', riderFix().pos);
        if (!w) return;
        void useRecorder.getState().addLegWaypoint(w);
        get().offer();
      },
      clear: () => set({ ...blank, restored: false }),
    }),
    {
      name: 'myto-legs', storage,
      partialize: ({ rideKey, plan, pickedAt, currentId, lineShown, prompt, arrival, atStart, held }) => ({ rideKey, plan, pickedAt, currentId, lineShown, prompt, arrival, atStart, held }),
      // Read back after the app closed: stop times and countdowns the rider could not see do not carry over.
      merge: (saved, current) => {
        const s = saved as Saved | undefined;
        if (!s) return current;
        if (s.rideKey === null) return { ...current, ...s };
        return { ...current, ...s, arrival: restoreArrival(s.arrival), prompt: restorePrompt(s.prompt, Date.now()), atStart: false, restored: true };
      },
    },
  ),
);

export type LegView = {
  /** The ride recording now has legs. */
  active: boolean;
  stops: TripStop[];
  progress: DayProgress;
  /** Where guidance is heading and the pass-through places on the way; null when heading nowhere. */
  leg: Leg<TripStop> | null;
  /** The place whose line is being followed. */
  lineStop?: TripStop;
  /** The destinations still to reach. */
  ahead: TripStop[];
};

/** The legs as they stand, for code outside React (auto-end, the GPS profile). */
export function legView(): LegView {
  const s = useLegs.getState();
  const r = useRecorder.getState();
  if (!s.plan || r.status !== 'running' || s.rideKey !== r.startedAt) return { active: false, stops: [], progress: {}, leg: null, ahead: [] };
  const { stops, progress } = legDay(s.plan);
  return { active: true, stops, progress, leg: s.currentId ? legTo(stops, progress, s.currentId) : null, lineStop: stops.find((x) => x.id === s.lineShown), ahead: ahead(stops, progress) };
}

/** `legView` for a screen: worked out again only when something it reads changes, not on every fix. */
export function useLegView(): LegView {
  const plan = useLegs((s) => s.plan);
  const rideKey = useLegs((s) => s.rideKey);
  const currentId = useLegs((s) => s.currentId);
  const lineShown = useLegs((s) => s.lineShown);
  const trips = useTrips((s) => s.trips);
  const rides = useRides((s) => s.rides);
  const waypoints = useRecorder((s) => s.waypoints);
  const status = useRecorder((s) => s.status);
  return useMemo(() => legView(), [plan, rideKey, currentId, lineShown, trips, rides, waypoints, status]); // eslint-disable-line react-hooks/exhaustive-deps -- legView reads the stores itself; these say when
}
