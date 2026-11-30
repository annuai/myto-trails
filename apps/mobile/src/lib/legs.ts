// A trip day ridden as legs: which place is next, when the rider got there or rode past it, and what to ask.
// Pure: the recorder, motion state, timers and storage sit outside (spec docs/superpowers/specs/2026-11-28-trip-day-legs-design.md).
// The rule behind all of it: nothing needs a tap while the bike is moving.

import { haversine, type LatLng } from './geo';

/** What the legs need of a place on a day. `via` is pass through: it steers the road and never asks. `line` is a trail or GPX line that starts there. */
export type LegStop = { id: string; name: string; point?: LatLng; via?: boolean; line?: unknown };
/** What happened to a place, recorded as a ride waypoint. `reopened` puts a done place back on the day. */
export type LegMark = 'arrived' | 'skipped' | 'reopened';
/** A ride waypoint that records a leg event. */
export type LegWaypoint = { name: string; lat: number; lng: number; stopId: string; leg: LegMark };
/** The latest event of each place that has one, by stop id. */
export type DayProgress = Record<string, LegMark>;
/** Where guidance is heading, and the pass-through places the road goes by first. */
export type Leg<S extends LegStop = LegStop> = { target: S; via: S[] };

/** Stopped this long inside the arrival radius is arrived. */
export const ARRIVE_STOP_MS = 45_000;
/** Within this of a place is "near" it: enough to arrive after a long stop, and to count as having come by. */
export const NEAR_M = 300;
/** Stopped this long near a place is arrived: parked round the corner. */
export const NEAR_STOP_MS = 3 * 60_000;
/** Having come near, this much closer to the next place (or further from this one) means it was ridden past. */
export const PASS_M = 1_000;
/** A last place the ride started inside counts only once the rider has been this far away. */
export const LEAVE_M = 1_000;
/** Worse than this, a fix cannot say whether the rider is at a place. */
export const MAX_ACC_M = 150;
/** Faster than this between two fixes is a GPS jump (250 km/h). */
const MAX_MPS = 70;
/** Distinct fixes that must agree before a place is called passed. */
const PASS_FIXES = 2;
/** How long a question waits for an answer while riding before it answers itself. */
export const AUTO_MS = 10_000;
/** How long Undo is offered after a skip. */
export const UNDO_MS = 30_000;
/** A skip question older than this when the app starts again is dropped. */
export const STALE_MS = 2 * 60_000;

/** How close counts as there: twice the fix's accuracy, from 75 to 150 m. */
export const arrivalRadius = (accM?: number): number => Math.min(150, Math.max(75, 2 * (accM ?? 0)));

// ---- The day ----

/** The waypoints of the rides in the order the rides began, so rides synced from two phones give the same day progress. */
export const dayWaypoints = <W>(rides: { startedAt: number; waypoints: W[] }[]): W[] =>
  [...rides].sort((a, b) => a.startedAt - b.startedAt).flatMap((r) => r.waypoints);

/** The latest event for each of the day's places. Derived, never stored, so two phones cannot conflict. `waypoints` oldest first. */
export function dayProgress(stops: LegStop[], waypoints: { stopId?: string; leg?: LegMark }[]): DayProgress {
  const ids = new Set(stops.map((s) => s.id));
  const out: DayProgress = {};
  for (const w of waypoints) if (w.stopId && w.leg && ids.has(w.stopId)) out[w.stopId] = w.leg;
  return out;
}

const pending = (p: DayProgress, s: LegStop) => p[s.id] === undefined || p[s.id] === 'reopened';
/** A place that can be asked about: somewhere on the map, and not pass through. */
const isDestination = (s: LegStop) => !!s.point && !s.via;

/**
 * The day's trail `slug` when it has no start on the phone and is not yet ridden. Legs step over a place with no point, so without this
 * the trail the rider chose would never be shown; the ride screen draws its line as a planned trail instead.
 */
export function unplacedTrail<S extends LegStop>(stops: S[], progress: DayProgress, slug: string | undefined): S | undefined {
  if (!slug) return undefined;
  return stops.find((s) => {
    const line = s.line as { kind?: string; slug?: string } | undefined;
    return !s.point && line?.kind === 'trail' && line.slug === slug && pending(progress, s);
  });
}

/** The leg to a chosen place, done or not: it, and the unridden pass-through places between the destination before it and it. */
export function legTo<S extends LegStop>(stops: S[], progress: DayProgress, id: string): Leg<S> | null {
  let via: S[] = [];
  for (const s of stops) {
    if (!s.point) continue; // a name-only place is not on the map, so legs step over it
    if (s.id === id) return { target: s, via: s.via ? [] : via };
    if (!s.via) via = [];
    else if (pending(progress, s)) via.push(s);
  }
  return null;
}

/**
 * The first destination still to reach, in day order (so one left behind by "Another place" comes back). With none left, any
 * pass-through places after the last destination are followed in turn. Null when the day is done.
 */
export function nextStop<S extends LegStop>(stops: S[], progress: DayProgress): Leg<S> | null {
  const first = stops.find((s) => isDestination(s) && pending(progress, s));
  if (first) return legTo(stops, progress, first.id);
  let trailing: S[] = [];
  for (const s of stops) {
    if (isDestination(s)) trailing = [];
    else if (s.point && pending(progress, s)) trailing.push(s);
  }
  return trailing[0] ? { target: trailing[0], via: [] } : null;
}

/** The destinations still to reach. */
export const ahead = <S extends LegStop>(stops: S[], progress: DayProgress): S[] => stops.filter((s) => isDestination(s) && pending(progress, s));

/** The destination after `targetId`: the next unreached one in day order, else one left behind. What "riding past" is judged against. */
export function followingStop<S extends LegStop>(stops: S[], progress: DayProgress, targetId: string): S | undefined {
  const at = stops.findIndex((s) => s.id === targetId);
  const left = ahead(stops, progress).filter((s) => s.id !== targetId);
  return left.find((s) => stops.indexOf(s) > at) ?? left[0];
}

/** The leg's first pass-through place, if the rider is now by it. In order only, so a loop cannot tick off a later one early. */
export function viaPassed<S extends LegStop>(via: S[], pos: LatLng, accM?: number): S | undefined {
  const first = via[0];
  if (!first?.point || (accM ?? 0) > MAX_ACC_M) return undefined;
  return haversine(pos, first.point) <= NEAR_M ? first : undefined;
}

/** The waypoint for a leg event, where the rider is (else at the place). Undefined when neither is known. */
export function legWaypoint(stop: LegStop, leg: LegMark, pos?: LatLng): LegWaypoint | undefined {
  const p = pos ?? stop.point;
  return p ? { name: stop.name, lat: p.lat, lng: p.lng, stopId: stop.id, leg } : undefined;
}

/** True for the bookkeeping waypoints that a ride story leaves out. An arrival is a real stop and stays. */
export const isLegMarker = (w: { leg?: LegMark }): boolean => w.leg === 'skipped' || w.leg === 'reopened';

/** The rider's own dropped waypoints. Leg records carry place names and are not theirs to count, retype or send to anyone. */
export const ownWaypoints = <W extends object>(waypoints: W[]): W[] => waypoints.filter((w) => !(w as { stopId?: string }).stopId);

// ---- Arriving and riding past ----

type Fix = { lat: number; lng: number; at: number; acc: number };
/** What is known about the approach to the current target. Plain JSON, so it can be saved. */
export type ArrivalState = {
  targetId: string | null;
  /** A usable fix has been judged for this target. */
  seen: boolean;
  /** False while the ride has not yet left a last place it started inside. */
  armed: boolean;
  /** Arrival has been said. */
  done: boolean;
  /** The rider has come within NEAR_M. */
  near: boolean;
  /** While near: the furthest the next place has been, and the closest this one has been. */
  refNextM: number;
  closestM: number | null;
  passFixes: number;
  stoppedSince: number | null;
  /** The last fix believed, and one that jumped too far to believe until another agrees. */
  fix: Fix | null;
  suspect: Fix | null;
};
/** The state for a target nothing is known about yet. Start from this whenever a leg begins, even to the same place again. */
export const startArrival: ArrivalState = { targetId: null, seen: false, armed: true, done: false, near: false, refNextM: 0, closestM: null, passFixes: 0, stoppedSince: null, fix: null, suspect: null };

/** A saved state, after the app was closed: how long the bike has stood is no longer known. */
export const restoreArrival = (s: ArrivalState): ArrivalState => ({ ...s, stoppedSince: null, suspect: null, passFixes: 0 });

/** What one step is told. */
export type ArrivalInput = {
  now: number;
  /** The newest fix and when it was taken. The same fix may be given again on a timer tick. */
  pos?: LatLng; posAt?: number; accM?: number;
  /** The reliable-stop signal (store/motion), and whether the ride is paused, by hand or by itself. */
  stopped: boolean; paused: boolean;
  /** The place being ridden to; none while a question about where to go is open. */
  target?: LegStop;
  /** The destination after it (`followingStop`). */
  next?: LegStop;
  /** The ride has only just started with this target, so being inside it already means the rider set off from there. */
  atStart?: boolean;
};

const reachable = (a: Fix, b: Fix) => haversine(a, b) <= MAX_MPS * Math.max(1, (b.at - a.at) / 1000) + a.acc + b.acc;

/** Takes in a fix. A poor one, an old one, or a lone jump leaves the believed position as it was. */
function believe(s: ArrivalState, i: ArrivalInput): { state: ArrivalState; fresh: boolean } {
  const same = { state: s, fresh: false };
  if (!i.pos || (i.accM ?? 0) > MAX_ACC_M) return same;
  const f: Fix = { lat: i.pos.lat, lng: i.pos.lng, at: i.posAt ?? i.now, acc: i.accM ?? 0 };
  if (s.fix && f.at <= s.fix.at) return same;
  if (s.fix && !reachable(s.fix, f)) {
    // The same suspect given again is still one fix: only a later one can back it up.
    if (!s.suspect || f.at <= s.suspect.at || !reachable(s.suspect, f)) return { state: { ...s, suspect: s.suspect?.at === f.at ? s.suspect : f }, fresh: false };
  }
  return { state: { ...s, fix: f, suspect: null }, fresh: true };
}

/**
 * One step of the watch on the current target only; every other place is ignored.
 * `arrived`: stopped 45 s or paused inside the radius, or stopped 3 min within 300 m. A line's start counts on entering the radius, and a
 * pass-through place on coming within 300 m. Said once.
 * `passed`: came within 300 m, then got 1 km closer to the next place (1 km further from this one when there is no next, or it is too
 * close for that to happen). May be said again after the rider comes back near.
 */
export function stepArrival(prev: ArrivalState, i: ArrivalInput): { state: ArrivalState; event: 'arrived' | 'passed' | null } {
  const target = i.target;
  if (!target?.point) return { state: startArrival, event: null };
  const base = prev.targetId === target.id ? prev : { ...startArrival, targetId: target.id, fix: prev.fix };
  const taken = believe(base, i);
  const s: ArrivalState = { ...taken.state, stoppedSince: i.stopped ? taken.state.stoppedSince ?? i.now : null };
  const no = { state: s, event: null };
  // Nothing believed yet (no fix, or only poor ones): nothing can be said, and "already there at the start" waits for one.
  if (s.done || !s.fix) return no;
  const d = haversine(s.fix, target.point);
  const inside = d <= arrivalRadius(s.fix.acc);
  const arrived = () => ({ state: { ...s, done: true }, event: 'arrived' as const });
  if (!s.seen) {
    s.seen = true;
    // Already there as the ride starts. With more to follow, that is the starting place: done, never "Skip it?". As the only place
    // left (a loop home), it counts only after the rider has been away. A line or pass-through place follows its usual rule below.
    if (i.atStart && inside && !target.line && !target.via) {
      if (i.next) return arrived();
      s.armed = false;
    }
  }
  if (!s.armed) {
    if (d < LEAVE_M) return no;
    s.armed = true;
  }
  if (target.via) return d <= NEAR_M ? arrived() : no;
  const stood = s.stoppedSince === null ? 0 : i.now - s.stoppedSince;
  if ((inside && (!!target.line || i.paused || stood >= ARRIVE_STOP_MS)) || (d <= NEAR_M && stood >= NEAR_STOP_MS)) return arrived();

  const dNext = i.next?.point ? haversine(s.fix, i.next.point) : 0;
  if (d <= NEAR_M) {
    s.near = true;
    s.refNextM = Math.max(s.refNextM, dNext);
    s.closestM = Math.min(s.closestM ?? d, d);
    s.passFixes = 0;
    return no;
  }
  if (!taken.fresh) return no;
  // Two places close together: the rider can never get 1 km closer to the next one, so distance from this one decides.
  const byNext = !!i.next?.point && haversine(target.point, i.next.point) > PASS_M + NEAR_M;
  const gone = s.near && !i.stopped && !i.paused && (byNext ? s.refNextM - dNext >= PASS_M : d - (s.closestM ?? d) >= PASS_M);
  s.passFixes = gone ? s.passFixes + 1 : 0;
  if (s.passFixes < PASS_FIXES) return no;
  return { state: { ...s, near: false, refNextM: 0, closestM: null, passFixes: 0 }, event: 'passed' };
}

// ---- The questions ----

/** What the rider is being asked. A `deadline` is when the question answers itself; null while it waits for the bike to move. */
export type LegPrompt =
  | { kind: 'idle' }
  /** Arrived: "Off to X?" comes when the rider moves off. */
  | { kind: 'waiting'; stopId: string }
  /** "Off to X?" `choosing`: the list for Another place is open. */
  | { kind: 'offTo'; stopId: string; deadline: number | null; choosing: boolean }
  /** "Show the route on the map?" at the start of a trail or GPX line at `stopId`. */
  | { kind: 'showLine'; stopId: string; nextId: string | null; deadline: number | null }
  /** "Skip X?" */
  | { kind: 'skip'; stopId: string; nextId: string | null; deadline: number }
  | { kind: 'undo'; stopId: string; until: number };

/** `go`, `another`, `notNow` answer "Off to X?"; `yes`, `no` the line; `skip`, `keep` "Skip X?"; `undo` the skip. */
export type LegAnswer = 'go' | 'another' | 'notNow' | 'yes' | 'no' | 'skip' | 'keep' | 'undo';

/** `riding` is true only while the ride is running and the bike is really moving: not paused, stopped or on foot. */
export type LegEvent = { now: number } & (
  /** `nextId`: `nextStop` once this place is done. `isTarget`: a pass-through place that was itself the target. */
  | { type: 'arrived'; stopId: string; nextId: string | null; line?: boolean; via?: boolean; isTarget?: boolean; riding: boolean }
  | { type: 'passed'; stopId: string; nextId: string | null }
  /** Ask "Off to X?" now: a followed line has ended, or the app came back with no current leg. */
  | { type: 'offer'; stopId: string; riding: boolean }
  | { type: 'movedOff'; riding: boolean }
  | { type: 'tick'; riding: boolean }
  | { type: 'answer'; answer: LegAnswer }
  /** A place chosen from the list. `done`: it was arrived at or skipped before. */
  | { type: 'pick'; stopId: string; done?: boolean }
);

/** What the host must do, in order. `go`: make it the current leg, from `startArrival`. `clear`: no current leg. */
export type LegEffect =
  | { type: 'mark'; stopId: string; mark: LegMark }
  | { type: 'go'; stopId: string }
  | { type: 'clear' }
  | { type: 'showLine'; stopId: string };

type Step = { state: LegPrompt; effects: LegEffect[] };
const IDLE: LegPrompt = { kind: 'idle' };
const to = (state: LegPrompt, ...effects: LegEffect[]): Step => ({ state, effects });
const goOr = (id: string | null): LegEffect => (id ? { type: 'go', stopId: id } : { type: 'clear' });
const mark = (stopId: string, m: LegMark): LegEffect => ({ type: 'mark', stopId, mark: m });
const offTo = (stopId: string, now: number, riding: boolean): LegPrompt => ({ kind: 'offTo', stopId, deadline: riding ? now + AUTO_MS : null, choosing: false });
const skipped = (p: { stopId: string; nextId: string | null }, now: number): Step =>
  to({ kind: 'undo', stopId: p.stopId, until: now + UNDO_MS }, mark(p.stopId, 'skipped'), goOr(p.nextId));
const shown = (stopId: string): Step => to(IDLE, { type: 'showLine', stopId });

/** One step of the questions. An answer to a question no longer showing does nothing. */
export function stepLegPrompt(p: LegPrompt, e: LegEvent): Step {
  const { now } = e;
  switch (e.type) {
    case 'arrived': {
      if (e.via) return { state: p, effects: [mark(e.stopId, 'arrived'), ...(e.isTarget ? [goOr(e.nextId)] : [])] };
      const done: LegEffect[] = [mark(e.stopId, 'arrived'), { type: 'clear' }];
      if (e.line) return to({ kind: 'showLine', stopId: e.stopId, nextId: e.nextId, deadline: e.riding ? now + AUTO_MS : null }, ...done);
      return to(e.nextId ? { kind: 'waiting', stopId: e.nextId } : IDLE, ...done);
    }
    case 'passed':
      if (p.kind === 'skip' && p.stopId === e.stopId) return to(p);
      return to({ kind: 'skip', stopId: e.stopId, nextId: e.nextId, deadline: now + AUTO_MS });
    case 'offer':
      return to(p.kind === 'idle' || p.kind === 'waiting' ? offTo(e.stopId, now, e.riding) : p);
    case 'movedOff':
      return to(p.kind === 'waiting' ? offTo(p.stopId, now, e.riding) : p);
    case 'pick':
      return to(IDLE, ...(e.done ? [mark(e.stopId, 'reopened')] : []), { type: 'go', stopId: e.stopId });
    case 'tick': {
      if (p.kind === 'waiting') return to(e.riding ? offTo(p.stopId, now, true) : p);
      if (p.kind === 'undo') return to(now >= p.until ? IDLE : p);
      // Skipping does not wait for the bike to move: the question only ever appears while it is moving.
      if (p.kind === 'skip') return now >= p.deadline ? skipped(p, now) : to(p);
      if (p.kind !== 'offTo' && p.kind !== 'showLine') return to(p);
      if (!e.riding) return to(p.deadline === null ? p : { ...p, deadline: null });
      // No countdown yet, or a clock set backwards: count from now.
      if (p.deadline === null || p.deadline - now > AUTO_MS) return to({ ...p, deadline: now + AUTO_MS });
      if (now < p.deadline) return to(p);
      return p.kind === 'offTo' ? to(IDLE, { type: 'go', stopId: p.stopId }) : shown(p.stopId);
    }
    case 'answer': {
      const a = e.answer;
      if (p.kind === 'waiting' || p.kind === 'offTo') {
        if (a === 'go') return to(IDLE, { type: 'go', stopId: p.stopId });
        if (a === 'notNow') return to(IDLE);
        // The countdown is held, not cancelled: riding off with the list open still goes to the place offered.
        if (a === 'another') return to({ kind: 'offTo', stopId: p.stopId, deadline: null, choosing: true });
      }
      if (p.kind === 'showLine') {
        if (a === 'yes') return shown(p.stopId);
        if (a === 'no') return to(p.nextId ? { kind: 'waiting', stopId: p.nextId } : IDLE);
      }
      if (p.kind === 'skip') {
        if (a === 'skip') return skipped(p, now);
        if (a === 'keep') return to(IDLE, { type: 'go', stopId: p.stopId });
      }
      if (p.kind === 'undo' && a === 'undo') return now < p.until ? to(IDLE, mark(p.stopId, 'reopened'), { type: 'go', stopId: p.stopId }) : to(IDLE);
      return to(p);
    }
  }
}

/**
 * A saved question, after the app was closed. No countdown carries over: the rider could not see it. "Off to X?" and the line question
 * count again once riding; a recent "Skip X?" gets a fresh 10 s and an old one is dropped, keeping the place.
 */
export function restorePrompt(p: LegPrompt, now: number): LegPrompt {
  switch (p.kind) {
    case 'offTo': return { ...p, deadline: null, choosing: false };
    case 'showLine': return { ...p, deadline: null };
    case 'skip': return now - p.deadline > STALE_MS ? IDLE : { ...p, deadline: now + AUTO_MS };
    case 'undo': return now >= p.until ? IDLE : p;
    default: return p;
  }
}

/**
 * A question set aside while the screen guides somewhere else (a rider being helped, a chosen place). No countdown carries across: it
 * would answer itself the moment the legs come back. A "Skip X?" is dropped, keeping the place.
 */
export function holdPrompt(p: LegPrompt): LegPrompt {
  switch (p.kind) {
    case 'offTo': return { ...p, deadline: null, choosing: false };
    case 'showLine': return { ...p, deadline: null };
    case 'skip': return IDLE;
    default: return p;
  }
}

/** Whole seconds until the question answers itself, for the card; null when it is not counting. */
export const countdownSec = (p: LegPrompt, now: number): number | null =>
  'deadline' in p && p.deadline !== null ? Math.max(0, Math.ceil((p.deadline - now) / 1000)) : null;
