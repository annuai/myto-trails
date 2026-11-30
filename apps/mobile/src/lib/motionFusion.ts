import { haversine, type LatLng } from './geo';
import { keepsPoint, measureFix } from './liveSpeed';
import { driftRadius } from './track';

/**
 * Whether the rider is riding, crawling in traffic, stopped, or on foot, from several weak signals instead of GPS speed alone.
 * Pure like lib/motion: the sensors and the OS sit outside, events go in, a state with a confidence comes out. Thresholds below are
 * first guesses for a phone in a pocket; they are meant to be tuned by replaying recorded rides (see motionReplay).
 */
export type Activity = 'riding' | 'crawling' | 'stopped_brief' | 'stopped_parked' | 'on_foot' | 'unknown';
/** What the phone's own activity recognition says, when it is allowed and available. */
export type OsActivity = 'automotive' | 'cycling' | 'walking' | 'stationary' | 'unknown';
/** One answer from it (lib/osActivity). `conf` is 0 to 1; `inVehicle` marks a stationary phone that is still in a vehicle (iOS). */
export type OsReading = { t: number; activity: OsActivity; conf: number; inVehicle?: boolean; /** when this activity began, where the phone's history knows */ since?: number };

/** One reading fed to the detector: a GPS fix or an accelerometer window. */
export type Evidence =
  | { k: 'gps'; t: number; lat: number; lng: number; /** metres per second; null or negative means no reading */ speed?: number | null; /** metres */ acc?: number }
  | { k: 'shake'; t: number; /** spread of the acceleration magnitude over a short window, in g */ vib: number; /** steps per second when the window shows a walking rhythm, else 0 */ stepHz: number }
  | ({ k: 'os' } & OsReading)
  /** The step counter saw steps. Its own kind, so it cannot overwrite the activity reading. */
  | { k: 'steps'; t: number }
  | { k: 'tick'; t: number };

/** A kept fix: `kmh` is the displacement-confirmed speed (lib/liveSpeed), `heard` says the phone gave a speed reading of its own. */
type Fix = { t: number; lat: number; lng: number; kmh: number; heard: boolean; /** the phone's own reading in km/h, when `heard` */ own?: number; acc: number };
/** What the detector believes: the activity, how sure it is, since when, and the fixes it keeps. */
export type Fusion = {
  state: Activity;
  /** 0 to 1: how much the evidence backs the state. Consumers act on a stop only above their own bar. */
  confidence: number;
  /** when the state began */
  since: number;
  fixes: Fix[];
  /** the last kept point, which the next fix's speed is measured from, as the recorder does */
  anchor?: LatLng;
  shake?: { t: number; vib: number; stepHz: number };
  /** the latest activity reading; `since` is when the same activity was first reported without a gap */
  os?: OsReading & { since: number };
  /** when the step counter last saw steps */
  steps?: number;
  /** until when "stationary" is not believed, because GPS showed the bike moving while the phone said it */
  distrustUntil?: number;
  candidate?: { state: Activity; since: number };
  /** when evidence last arrived, of any kind */
  lastAt: number;
};
/** The state before anything has been seen: unknown. */
export const initialFusion: Fusion = { state: 'unknown', confidence: 0, since: 0, fixes: [], lastAt: 0 };

// Evidence windows and freshness (ms).
const WINDOW_MS = 30_000;
const GPS_FRESH_MS = 10_000;
const SHAKE_FRESH_MS = 6_000;
const OS_FRESH_MS = 20_000;
// GPS counts only at this accuracy or better (metres).
const GOOD_ACC_M = 25;
// Speeds (km/h).
const RIDING_KMH = 15;
const CRAWL_KMH = 4;
const STILL_KMH = 2;
/** Faster than this is not someone walking. */
export const WALK_MAX_KMH = 12;
// Net displacement over the window counts as travel when it clears this many fix accuracies.
const TRAVEL_ACCURACIES = 2;
const TRAVEL_MIN_M = 15;
const TRAVEL_MIN_SPAN_MS = 8_000;
// Travel is judged on the last stretch only, so a stop is not hidden by the road just ridden.
const TRAVEL_WINDOW_MS = 12_000;
// Below crawling speed, a position that drifted no more than its own accuracy over the window went nowhere. Never under 8 m
// (wander on a good fix), never over 12 m (about 3.6 km/h across the window, so poor accuracy cannot hide a crawl).
const STILL_MIN_M = 8;
const STILL_MAX_M = 12;
// Acceleration spread (g): a bike on the road in a pocket vs. a body walking.
const VIB_ON = 0.03;
const WALK_VIB = 0.15;
const STEP_HZ_MIN = 1.2;
const STEP_HZ_MAX = 3;
// How long a different reading must hold before the state changes (ms). Leaving a movement state is slower than entering it.
const ENTER_MOVING_MS = 5_000;
const LEAVE_MOVING_MS = 20_000;
const ENTER_FOOT_MS = 6_000;
const LEAVE_FOOT_MS = 6_000;
const PARKED_AFTER_MS = 120_000;
// The activity reading. From OS_STRONG it can decide something; below that it only nudges the confidence.
const OS_STRONG = 0.5;
// "Stationary" shortens a stop only when this sure, held this long and this fresh. Walking this sure enters on foot sooner.
const OS_SURE = 0.66;
const OS_HELD_MS = 3_000;
const OS_STOP_FRESH_MS = 15_000;
// This sure (iOS "high"), a stop takes the shortest hold and a phone out of a vehicle is parked sooner.
const OS_HIGH = 0.9;
// Held this long (from the history, on opening an unfinished ride), one good fix with no travel is enough.
const OS_LONG_HELD_MS = 30_000;
const OS_DISTRUST_MS = 30_000;
// A stop the OS corroborates may use poorer fixes, but past GOOD_ACC_M only ones with a speed reading: a position frozen in a
// tunnel reads 0 km/h with nothing behind it.
const CORROBORATE_ACC_M = 35;
const CORROBORATE_DRIFT_MAX_M = 30;
const CORROBORATE_DRIFT_MIN_M = 12;
// The newest stretch of fixes, and how much of it must be covered before it can say the road in the travel window is behind us.
const TAIL_MS = 5_000;
const TAIL_SPAN_MS = 4_000;
const ENTER_FOOT_OS_MS = 3_000;
const STOP_HOLD_HIGH_MS = 5_000;
const STOP_HOLD_OS_MS = 8_000;
const PARKED_OS_AFTER_MS = 60_000;
// With no evidence at all the last state is held this long, then it is unknown.
const HOLD_MS = 30_000;

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]! : null; };
const moving = (a: Activity) => a === 'riding' || a === 'crawling';
const stopped = (a: Activity) => a === 'stopped_brief' || a === 'stopped_parked';

/** `hold` overrides how long this reading must last before the state changes, where the OS reading shortens it. */
type Reading = { state: Activity; confidence: number; hold?: number };

const vehicle = (a?: OsActivity) => a === 'automotive' || a === 'cycling';
const goodFixes = (s: Fusion, now: number, ms: number) => s.fixes.filter((f) => f.acc <= GOOD_ACC_M && now - f.t <= ms);
const corroborating = (s: Fusion, now: number, ms: number) => s.fixes.filter((f) => now - f.t <= ms && (f.acc <= GOOD_ACC_M || (f.heard && f.acc <= CORROBORATE_ACC_M)));
const spanOf = (fs: Fix[]) => (fs.length ? fs[fs.length - 1]!.t - fs[0]!.t : 0);
const movedOf = (fs: Fix[]) => (fs.length ? haversine(fs[0]!, fs[fs.length - 1]!) : 0);
const noiseOf = (fs: Fix[]) => Math.max(0, ...fs.map((f) => f.acc));
const stopLimit = (fs: Fix[]) => Math.min(CORROBORATE_DRIFT_MAX_M, Math.max(CORROBORATE_DRIFT_MIN_M, noiseOf(fs)));
/** How far a position may drift over the window and still count as standing, on GPS alone. */
const tightLimit = (noise: number) => Math.max(STILL_MIN_M, Math.min(STILL_MAX_M, driftRadius(noise)));
/** Metres covered per window, from the middle of the older half to the middle of the newer: one wandering fix moves it little. */
function driftOf(fs: Fix[]): number {
  const half = fs.length >> 1;
  if (!half) return 0;
  const mid = (xs: Fix[]) => ({ t: xs.reduce((n, f) => n + f.t, 0) / xs.length, lat: xs.reduce((n, f) => n + f.lat, 0) / xs.length, lng: xs.reduce((n, f) => n + f.lng, 0) / xs.length });
  const a = mid(fs.slice(0, half)), b = mid(fs.slice(-half));
  return b.t > a.t ? (haversine(a, b) * TRAVEL_WINDOW_MS) / (b.t - a.t) : 0;
}
/** Net displacement over the travel window clears what the fixes' accuracy could explain. */
function isTravelling(recent: Fix[]): boolean {
  return spanOf(recent) >= TRAVEL_MIN_SPAN_MS && movedOf(recent) > Math.max(TRAVEL_MIN_M, TRAVEL_ACCURACIES * noiseOf(recent));
}
/** The confirmed speed on recent good fixes (median km/h), or null with none. */
export const gpsKmh = (s: Fusion, now: number) => median(goodFixes(s, now, GPS_FRESH_MS).map((f) => f.kmh));
/**
 * The safety rule: while this is true the bike is not stopped, whatever the OS or a held state says. True at crawling speed or more,
 * or when the position covers ground. Ground covered earlier in the window does not count once the newest fixes all stand on one
 * spot, or a stop could not be seen until the road just ridden had aged out.
 */
export function gpsShowsTravel(s: Fusion, now: number): boolean {
  const kmh = gpsKmh(s, now);
  if (kmh !== null && kmh >= CRAWL_KMH) return true;
  if (!isTravelling(goodFixes(s, now, TRAVEL_WINDOW_MS))) return false;
  const tail = corroborating(s, now, TAIL_MS);
  return !(spanOf(tail) >= TAIL_SPAN_MS && tail.every((f) => f.kmh < STILL_KMH) && movedOf(tail) <= stopLimit(tail));
}

/** The activity reading still worth using: fresh, known, and not a "stationary" that GPS has just contradicted. */
function osNow(s: Fusion, now: number) {
  const os = s.os;
  if (!os || now - os.t > OS_FRESH_MS || os.activity === 'unknown') return undefined;
  return os.activity === 'stationary' && now < (s.distrustUntil ?? 0) ? undefined : os;
}

/** Whether the OS "stationary" and slow, still fixes together make a stop (idle shaking does not count against it). */
function corroboratedStill(s: Fusion, now: number, heldMs: number): boolean {
  const fresh = corroborating(s, now, GPS_FRESH_MS);
  const kmh = median(fresh.map((f) => f.kmh));
  if (kmh === null || kmh >= CRAWL_KMH) return false;
  const recent = corroborating(s, now, TRAVEL_WINDOW_MS);
  // The wider limits below may only widen on GPS noise, never on speed. A confirmed speed reads 0 while a fix is inside its drift
  // radius, even on a creeping bike, so the phone's own readings must be under crawling too.
  const own = median(fresh.flatMap((f) => (f.own === undefined ? [] : [f.own])));
  // With no reading at all, position alone let a walking-pace creep through between wanders. The one exception is the first fix on
  // opening an unfinished ride, when the phone's history says it has been still for a long while.
  if (own === null) return heldMs >= OS_LONG_HELD_MS && recent.length === 1;
  if (own >= CRAWL_KMH) return false;
  if (kmh < STILL_KMH) { const tail = corroborating(s, now, TAIL_MS); return movedOf(tail) <= stopLimit(tail); }
  return spanOf(recent) >= TAIL_SPAN_MS && driftOf(recent) <= stopLimit(recent);
}

/** What the evidence says right now, with no memory of what was said before. */
function read(s: Fusion, now: number): Reading {
  const fresh = goodFixes(s, now, GPS_FRESH_MS);
  const kmh = gpsKmh(s, now);
  const heard = fresh.some((f) => f.heard);
  const shake = s.shake && now - s.shake.t <= SHAKE_FRESH_MS ? s.shake : undefined;
  const os = osNow(s, now);
  const strong = os && os.conf >= OS_STRONG ? os.activity : undefined;
  const inVehicle = vehicle(strong);
  // A step counter can be set off by a vehicle's shaking, so the OS saying "vehicle" outranks it.
  const steps = s.steps !== undefined && now - s.steps <= OS_FRESH_MS && !inVehicle;
  const vibrating = !!shake && shake.vib >= VIB_ON;
  const stepping = !!shake && shake.stepHz >= STEP_HZ_MIN && shake.stepHz <= STEP_HZ_MAX && shake.vib >= WALK_VIB;
  const recent = goodFixes(s, now, TRAVEL_WINDOW_MS);
  const span = spanOf(recent);
  const noise = noiseOf(recent);
  const drift = driftOf(recent);
  const travelling = isTravelling(recent);
  const shown = gpsShowsTravel(s, now);
  const hasGps = fresh.length > 0;
  // The OS agreeing (or not) moves the confidence, never the state on its own.
  const said: OsActivity | undefined = os?.activity ?? (steps ? 'walking' : undefined);
  const agree = (a: Activity) => {
    if (!said) return 0;
    if ((vehicle(said) && moving(a)) || (said === 'walking' && a === 'on_foot') || (said === 'stationary' && stopped(a))) return 0.1;
    // "In a vehicle" while GPS stands still is a red light: it says nothing against the stop.
    return vehicle(said) && stopped(a) && hasGps && !shown ? 0 : -0.1;
  };
  const out = (state: Activity, confidence: number, hold?: number): Reading => ({ state, confidence: Math.max(0, Math.min(1, confidence + agree(state))), hold });
  const footHold = os?.activity === 'walking' && os.conf >= OS_SURE && kmh !== null && kmh < WALK_MAX_KMH ? ENTER_FOOT_OS_MS : undefined;

  // On foot: a walking rhythm with no vehicle speed. It beats "slow GPS", which is what walking around the bike looks like.
  // Never while the OS says vehicle, cycling included: Android reads a motorbike as a bicycle.
  if (stepping && (kmh === null || kmh < WALK_MAX_KMH) && !inVehicle) return out('on_foot', hasGps ? 0.85 : 0.7, footHold);
  if ((strong === 'walking' || steps) && !vibrating && (kmh === null || kmh < WALK_MAX_KMH)) return out('on_foot', 0.6, footHold);
  if (kmh !== null && kmh >= RIDING_KMH) return out('riding', 0.9);
  if (kmh !== null && kmh >= CRAWL_KMH) return out('crawling', vibrating || travelling ? 0.8 : 0.6);
  // The OS says the phone is still and nothing from GPS or the steps disagrees: a stop, after a short hold.
  if (os?.activity === 'stationary' && os.conf >= OS_SURE && now - os.t <= OS_STOP_FRESH_MS && now - os.since >= OS_HELD_MS && !stepping && !steps && !shown && corroboratedStill(s, now, now - os.since)) {
    return out('stopped_brief', 0.9, os.conf >= OS_HIGH ? STOP_HOLD_HIGH_MS : STOP_HOLD_OS_MS);
  }
  if (travelling) return out(vibrating || inVehicle ? 'riding' : 'crawling', 0.7);
  // Below crawling speed on good GPS. A phone that gives no speed reading is judged by position alone, so only after a while.
  const watched = span >= TRAVEL_MIN_SPAN_MS;
  if (kmh !== null && (heard || watched)) {
    // Fixes that stayed put over the window outrank the shaking: an idling engine on a mount shakes too, and was held "crawling".
    // `drift` is scaled to the full window, or a creep seen for only 8 s would pass as standing.
    if (watched && drift <= tightLimit(noise)) return out('stopped_brief', shake && !vibrating ? 0.85 : 0.7);
    if (kmh < STILL_KMH) {
      // Too soon to know whether it goes anywhere (or it does): the shaking decides.
      if (vibrating) return out('crawling', 0.5);
      return out('stopped_brief', shake ? 0.85 : 0.7);
    }
    // 2 to 4 km/h and the position has moved: creeping. Without an answer here the old state was held for ever.
    if (watched) return out('crawling', 0.5);
  }
  // No usable GPS: the vibration alone says riding, and its absence for a while says stopped.
  if (!hasGps) {
    if (vibrating) return out('riding', 0.55);
    if (shake) return out('stopped_brief', 0.6);
  }
  return { state: 'unknown', confidence: 0 };
}

const Z: Record<Activity, number> = { riding: 0, crawling: 0, stopped_brief: 0, stopped_parked: 0, on_foot: 0, unknown: 0 };
/** How long a reading must hold to change from `from` to `to` (ms); 0 changes at once. `hold` is the reading's own shorter wait. */
function holdFor(from: Activity, { state: to, confidence, hold }: Reading): number {
  if (to === 'unknown') return HOLD_MS;
  if (to === 'on_foot') return hold ?? ENTER_FOOT_MS;
  if (from === 'on_foot') return LEAVE_FOOT_MS;
  if (moving(to)) return confidence >= 0.9 ? 0 : ENTER_MOVING_MS;
  if (moving(from) && stopped(to)) return hold ?? LEAVE_MOVING_MS;
  return Z[to];
}

function advance(s: Fusion, now: number): Fusion {
  const r = read(s, now);
  let { state, confidence, since, candidate } = s;
  if (r.state === 'unknown') {
    // Nothing to go on: keep the state, losing confidence as the silence grows, and give it up after the hold.
    const silent = now - s.lastAt;
    if (silent > HOLD_MS && state !== 'unknown') return { ...s, state: 'unknown', confidence: 0, since: now, candidate: undefined };
    return { ...s, confidence: state === 'unknown' ? 0 : Math.min(confidence, 0.4), candidate: undefined };
  }
  // A stop that has lasted long enough with the bike quiet is parked, not waiting at a light. A phone the OS is sure is still, and
  // not in a vehicle, needs half the wait.
  let target: Reading = r;
  if (state === 'stopped_parked' && r.state === 'stopped_brief') target = { state: 'stopped_parked', confidence: r.confidence };
  const os = osNow(s, now);
  const offBike = os?.activity === 'stationary' && !os.inVehicle && os.conf >= OS_HIGH && now - os.since >= PARKED_OS_AFTER_MS;
  if (state === 'stopped_brief' && r.state === 'stopped_brief' && now - since >= (offBike ? PARKED_OS_AFTER_MS : PARKED_AFTER_MS) && !(s.shake && now - s.shake.t <= SHAKE_FRESH_MS && s.shake.vib >= VIB_ON)) target = { state: 'stopped_parked', confidence: r.confidence };
  if (target.state === state) return { ...s, confidence: target.confidence, candidate: undefined };
  if (!candidate || candidate.state !== target.state) candidate = { state: target.state, since: now };
  if (now - candidate.since >= holdFor(state, target)) return { ...s, state: target.state, confidence: target.confidence, since: now, candidate: undefined };
  return { ...s, candidate };
}

/**
 * Marks "stationary" as not to be believed for a while when the newest fix is moving too: a stale reading would otherwise shorten the
 * next stop. The newest fix is asked as well, so the OS reporting a real stop a moment before the median catches up is not punished.
 */
function distrust(s: Fusion, now: number): Fusion {
  if (s.os?.activity !== 'stationary' || now - s.os.t > OS_FRESH_MS) return s;
  const last = goodFixes(s, now, TAIL_MS).pop();
  return last && last.kmh >= CRAWL_KMH && gpsShowsTravel(s, now) ? { ...s, distrustUntil: now + OS_DISTRUST_MS } : s;
}

/** Takes one piece of evidence and returns the new state. Out-of-order events are dropped. */
export function stepFusion(s: Fusion, e: Evidence): Fusion {
  if (e.k !== 'tick' && e.t < s.lastAt - 1000) return s;
  // A tick is not evidence: it must not hide how long the silence has lasted. Nor is an activity reading, which lib/osActivity
  // repeats on a timer: counted, it would keep a stop fresh after GPS and the sensors had gone quiet.
  let next: Fusion = e.k === 'tick' || e.k === 'os' ? { ...s } : { ...s, lastAt: Math.max(s.lastAt, e.t) };
  if (e.k === 'gps') {
    const point: LatLng = { lat: e.lat, lng: e.lng, t: e.t, acc: e.acc, speed: e.speed };
    const m = measureFix(s.anchor, point);
    const own = e.speed != null && e.speed >= 0 ? e.speed * 3.6 : undefined;
    const fix: Fix = { t: e.t, lat: e.lat, lng: e.lng, kmh: m.kmh, heard: own !== undefined, own, acc: e.acc ?? 50 };
    next = { ...next, fixes: [...s.fixes.filter((f) => e.t - f.t <= WINDOW_MS), fix], anchor: keepsPoint(s.anchor, point, m) ? point : s.anchor };
  } else if (e.k === 'shake') next = { ...next, shake: { t: e.t, vib: e.vib, stepHz: e.stepHz } };
  else if (e.k === 'steps') next = { ...next, steps: e.t };
  else if (e.k === 'os') {
    const same = s.os && s.os.activity === e.activity && e.t - s.os.t <= OS_FRESH_MS ? s.os.since : e.t;
    next = { ...next, os: { t: e.t, activity: e.activity, conf: e.conf, inVehicle: e.inVehicle, since: Math.min(same, e.since ?? e.t) } };
  }
  return advance(e.k === 'gps' || e.k === 'os' ? distrust(next, e.t) : next, e.t);
}

/** The state is a stop the app may act on: stopped, and sure enough. */
export const isStoppedConfident = (s: Fusion, bar = 0.6) => stopped(s.state) && s.confidence >= bar;
/** Counts as riding for the break reminder: moving, or a short stop that has not become a break. */
export const isRidingSession = (s: Fusion) => moving(s.state) || s.state === 'stopped_brief' || s.state === 'unknown';

/** One accelerometer reading with its time. */
export type Sample = { t: number; x: number; y: number; z: number };
/**
 * Turns a window of raw accelerometer samples (g, any rate from about 8 Hz) into `vib` and `stepHz`: the spread of the magnitude, and
 * the rate of upward crossings of its mean when the swing is big enough to be a stride.
 */
export function summariseWindow(samples: Sample[]): { vib: number; stepHz: number } {
  if (samples.length < 8) return { vib: 0, stepHz: 0 };
  const mag = samples.map((p) => Math.hypot(p.x, p.y, p.z));
  const mean = mag.reduce((a, b) => a + b, 0) / mag.length;
  const vib = Math.sqrt(mag.reduce((a, b) => a + (b - mean) ** 2, 0) / mag.length);
  const seconds = (samples[samples.length - 1]!.t - samples[0]!.t) / 1000;
  if (seconds <= 0 || vib < WALK_VIB) return { vib, stepHz: 0 };
  let crossings = 0;
  for (let i = 1; i < mag.length; i++) if (mag[i - 1]! < mean && mag[i]! >= mean) crossings++;
  const hz = crossings / seconds;
  return { vib, stepHz: hz >= STEP_HZ_MIN && hz <= STEP_HZ_MAX ? hz : 0 };
}
