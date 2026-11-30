import { describe, expect, it } from 'vitest';
import { summariseWindow, isStoppedConfident, initialFusion, stepFusion, gpsShowsTravel, type Evidence, type OsActivity } from './motionFusion';
import { createMotionStore } from '@/store/motionCore';
import { replay, score, type Truth } from './motionReplay';

// A tiny deterministic noise source so traces repeat.
const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296) - 0.5;
const M = 1 / 111_320; // degrees of latitude per metre

type Leg = { secs: number; kmh: number; acc: number; vib: number; stepHz?: number; gps?: boolean; jitterKmh?: number };
/** Builds a trace of one GPS fix and one shake a second along a straight road, each leg with its own speed, accuracy and shaking. */
function trace(legs: Leg[], seed = 1): { events: Evidence[]; ends: number[] } {
  const r = rng(seed), events: Evidence[] = [], ends: number[] = [];
  let t = 0, lat = 12, lng = 77;
  for (const L of legs) {
    for (let i = 0; i < L.secs; i++, t += 1000) {
      const v = Math.max(0, L.kmh + (L.jitterKmh ?? 0) * r() * 2) / 3.6;
      lat += v * M;
      if (L.gps !== false) events.push({ k: 'gps', t, lat: lat + r() * L.acc * M * 0.8, lng: lng + r() * L.acc * M * 0.8, speed: v, acc: L.acc });
      events.push({ k: 'shake', t, vib: L.vib, stepHz: L.stepHz ?? 0 });
    }
    ends.push(t);
  }
  return { events, ends };
}

const truthOf = (ends: number[], states: Truth[number]['state'][]): Truth => ends.map((to, i) => ({ from: i ? ends[i - 1]! : 0, to, state: states[i]! }));

describe('stepFusion on realistic made-up rides', () => {
  it('rides, waits at a light with noisy GPS, rides again: stops once, no flapping', () => {
    const { events, ends } = trace([
      { secs: 60, kmh: 40, acc: 8, vib: 0.06 },
      { secs: 40, kmh: 0, acc: 35, vib: 0.0, jitterKmh: 2 },
      { secs: 60, kmh: 40, acc: 8, vib: 0.06 },
    ]);
    const s = score(replay(events), truthOf(ends, ['moving', 'stopped', 'moving']));
    expect(s.flips).toBeLessThanOrEqual(2);
    expect(s.delays[1]).toBeLessThanOrEqual(35_000);
  });

  it('crawling in traffic at 5 km/h with poor GPS stays moving', () => {
    const { events, ends } = trace([{ secs: 40, kmh: 40, acc: 8, vib: 0.06 }, { secs: 120, kmh: 5, acc: 22, vib: 0.05, jitterKmh: 3 }]);
    const s = score(replay(events), truthOf(ends, ['moving', 'moving']));
    expect(s.wrongShare).toBeLessThan(0.1);
  });

  it('stopped with the engine idling and GPS wandering is not called riding for good', () => {
    const { events, ends } = trace([{ secs: 40, kmh: 50, acc: 8, vib: 0.06 }, { secs: 90, kmh: 0, acc: 20, vib: 0.0, jitterKmh: 1.5 }]);
    const tl = replay(events);
    expect(tl[tl.length - 1]!.state.startsWith('stopped')).toBe(true);
    expect(score(tl, truthOf(ends, ['moving', 'stopped'])).delays[1]).toBeLessThanOrEqual(35_000);
  });

  it('a long quiet stop becomes parked', () => {
    const { events } = trace([{ secs: 30, kmh: 40, acc: 8, vib: 0.06 }, { secs: 200, kmh: 0, acc: 12, vib: 0.0 }]);
    const tl = replay(events);
    expect(tl[tl.length - 1]!.state).toBe('stopped_parked');
  });

  it('walking around the bike at a fuel stop is on foot, not riding', () => {
    const { events, ends } = trace([{ secs: 40, kmh: 40, acc: 8, vib: 0.06 }, { secs: 60, kmh: 4, acc: 10, vib: 0.3, stepHz: 2 }]);
    const s = score(replay(events), truthOf(ends, ['moving', 'on_foot']));
    expect(s.delays[1]).toBeLessThanOrEqual(15_000);
    expect(s.wrongShare).toBeLessThan(0.2);
  });

  it('a tunnel with no GPS but a shaking bike stays riding, and the stop afterwards is not confident until GPS returns', () => {
    const { events } = trace([{ secs: 30, kmh: 50, acc: 8, vib: 0.06 }, { secs: 40, kmh: 50, acc: 8, vib: 0.06, gps: false }]);
    const tl = replay(events);
    expect(tl[tl.length - 1]!.state).toBe('riding');
  });

  it('missing data never says stopped', () => {
    const { events } = trace([{ secs: 30, kmh: 50, acc: 8, vib: 0.06 }]);
    let s = events.reduce(stepFusion, initialFusion);
    s = stepFusion(s, { k: 'tick', t: 100_000 });
    expect(s.state).toBe('unknown');
    expect(isStoppedConfident(s)).toBe(false);
  });

  it('the OS saying automotive raises confidence of riding', () => {
    const { events } = trace([{ secs: 20, kmh: 10, acc: 8, vib: 0.05 }]);
    const plain = replay(events).pop()!;
    const withOs = replay([...events, { k: 'os', t: 19_500, activity: 'automotive', conf: 1 }]).pop()!;
    expect(withOs.confidence).toBeGreaterThan(plain.confidence);
  });
});

/** A bike standing on one spot: a fix and a shaking window a second, the phone reporting `mps` all the while. */
function standing(from: number, secs: number, { mps = 0, vib = 0, acc = 8, wander = 1 } = {}, seed = 3): Evidence[] {
  const r = rng(seed), out: Evidence[] = [];
  for (let i = 0; i < secs; i++) {
    const t = from + i * 1000;
    out.push({ k: 'gps', t, lat: 12.01 + r() * wander * M, lng: 77 + r() * wander * M, speed: mps, acc }, { k: 'shake', t, vib, stepHz: 0 });
  }
  return out;
}
/** A bike covering ground at a steady speed from the same spot. */
function rolling(from: number, secs: number, kmh: number, { vib = 0.06, acc = 8 } = {}): Evidence[] {
  const out: Evidence[] = [];
  for (let i = 0; i < secs; i++) {
    const t = from + i * 1000;
    out.push({ k: 'gps', t, lat: 12.01 + ((i + 1) * kmh / 3.6) * M, lng: 77, speed: kmh / 3.6, acc }, { k: 'shake', t, vib, stepHz: 0 });
  }
  return out;
}
const stoppedBy = (events: Evidence[], afterT: number) => replay(events).find((p) => p.t >= afterT && p.state.startsWith('stopped'))?.t;
const endOf = (events: Evidence[]) => events.reduce(stepFusion, initialFusion);

describe('a stopped bike is not held locked', () => {
  it('a parked phone that reports 1.6 m/s while not moving is stopped, as the speed tile says', () => {
    const events = [...rolling(0, 40, 40), ...standing(40_000, 60, { mps: 1.6 })];
    expect(stoppedBy(events, 40_000)).toBeLessThanOrEqual(75_000);
    expect(isStoppedConfident(endOf(events))).toBe(true);
  });

  it.each([2.2, 3, 3.9])('a reading of %s km/h that goes nowhere is a stop, not an unknown that keeps "riding"', (kmh) => {
    // The position hops 6 m to and fro on 5 m fixes: outside the drift radius, so the slow reading stands, yet nothing is covered.
    const hopping = standing(40_000, 90, { mps: kmh / 3.6, acc: 5, wander: 0 }).map((e, i) => (e.k === 'gps' ? { ...e, lat: e.lat + (i % 4 ? 6 : 0) * M } : e));
    expect(endOf([...rolling(0, 40, 40), ...hopping]).state.startsWith('stopped')).toBe(true);
  });

  it('an idling engine on a mount with good GPS and no travel is stopped', () => {
    const events = [...rolling(0, 40, 40), ...standing(40_000, 90, { vib: 0.06 })];
    expect(stoppedBy(events, 40_000)).toBeLessThanOrEqual(75_000);
    expect(isStoppedConfident(endOf(events))).toBe(true);
  });

  it('an idling engine with poor GPS is still judged by its shaking', () => {
    const events = [...rolling(0, 40, 40), ...standing(40_000, 90, { vib: 0.06, acc: 40 })];
    expect(endOf(events).state).toBe('riding');
  });

  it.each([[5, 8], [5, 22], [3, 5]])('a shaking crawl of %s km/h on %s m fixes covers ground and stays moving', (kmh, acc) => {
    const events = [...rolling(0, 120, kmh, { acc })];
    const after = replay(events).filter((p) => p.t >= 15_000);
    expect(after.every((p) => p.state === 'crawling' || p.state === 'riding')).toBe(true);
  });

  it('pulling away after a long idling stop is seen as moving within 10 s', () => {
    const away = rolling(200_000, 20, 30);
    const tl = replay([...standing(0, 200, { vib: 0.06 }), ...away]);
    const at = tl.find((p) => p.t >= 200_000 && (p.state === 'riding' || p.state === 'crawling'))!.t;
    expect(at).toBeLessThanOrEqual(210_000);
  });

  it('with no fixes at all, a calm accelerometer turns riding into a stop', () => {
    const calmOnly = Array.from({ length: 30 }, (_, i): Evidence => ({ k: 'shake', t: 40_000 + i * 2000, vib: 0.005, stepHz: 0 }));
    const events = [...rolling(0, 40, 40), ...calmOnly];
    expect(stoppedBy(events, 40_000)).toBeLessThanOrEqual(72_000);
    expect(isStoppedConfident(endOf(events))).toBe(true);
  });
});

/** The OS report as lib/osActivity feeds it: first at `from`, then re-emitted every 5 s until `to`. */
function osSays(from: number, to: number, activity: OsActivity, conf = 1, inVehicle?: boolean): Evidence[] {
  const out: Evidence[] = [];
  for (let t = from; t < to; t += 5000) out.push({ k: 'os', t, activity, conf, inVehicle });
  return out;
}
/** Feeds the store as the app does, with a clock tick a second, and notes the state and the typing answer after each event. */
function run(events: Evidence[]) {
  const m = createMotionStore();
  const out: { t: number; state: string; stopped: boolean; travel: boolean }[] = [];
  const sorted = [...events].sort((a, b) => a.t - b.t);
  let tick = sorted[0]!.t;
  const note = (t: number) => { const s = m.getState(); out.push({ t, state: s.activity, stopped: s.stopped, travel: gpsShowsTravel(s.fusion, t) }); };
  for (const e of sorted) {
    while (tick + 1000 < e.t) { tick += 1000; m.getState().refresh(tick); note(tick); }
    if (e.k === 'gps') m.getState().feed(e);
    else if (e.k === 'shake') m.getState().feedShake(e.t, e.vib, e.stepHz);
    else if (e.k === 'os') m.getState().feedOs(e);
    else if (e.k === 'steps') m.getState().feedSteps(e.t);
    note(e.t);
    tick = Math.max(tick, e.t);
  }
  return out;
}
/** Seconds after `from` until typing opens; Infinity when it never does. */
const unlockAfter = (events: Evidence[], from: number) => ((run(events).find((p) => p.t >= from && p.stopped)?.t ?? Infinity) - from) / 1000;
const everStopped = (events: Evidence[], from = 0) => run(events).some((p) => p.t >= from && (p.stopped || p.state.startsWith('stopped')));

describe('the OS activity reading', () => {
  const T = 40_000;
  const ride = rolling(0, 40, 40);
  const vehicle = osSays(0, T, 'automotive');

  it('a stop on good GPS is confidently stopped within 13 s', () => {
    const base = [...ride, ...standing(T, 60)];
    expect(unlockAfter([...base, ...vehicle, ...osSays(T + 4000, T + 60_000, 'stationary')], T)).toBeLessThanOrEqual(13);
    expect(unlockAfter(base, T)).toBeGreaterThan(25);
  });

  it.each([[1, 5000], [0.66, 4000]])('a red light with the engine shaking (in vehicle, confidence %s) opens within 15 s', (conf, at) => {
    const base = [...ride, ...standing(T, 60, { vib: 0.06 })];
    expect(unlockAfter([...base, ...vehicle, ...osSays(T + at, T + 60_000, 'stationary', conf, true)], T)).toBeLessThanOrEqual(15);
    expect(unlockAfter(base, T)).toBeGreaterThan(25);
  });

  it('22 m fixes wandering round a standing bike open within 20 s, sooner than without the OS', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const base = [...ride, ...standing(T, 90, { acc: 22, wander: 18 }, seed)];
      const withOs = unlockAfter([...base, ...vehicle, ...osSays(T + 5000, T + 90_000, 'stationary')], T);
      expect(withOs).toBeLessThanOrEqual(20);
      expect(withOs).toBeLessThan(unlockAfter(base, T));
    }
  });

  it.each([8, 22])('"stationary" while GPS shows 30 km/h on %s m fixes never says stopped', (acc) => {
    expect(everStopped([...rolling(0, 60, 30, { acc, vib: 0.005 }), ...osSays(0, 60_000, 'stationary')])).toBe(false);
  });

  it('a stale "stationary" does not hold typing open once the bike pulls away', () => {
    const away = rolling(T, 40, 6);
    const tl = run([...standing(0, 40), ...away, ...osSays(5000, T + 40_000, 'stationary')]);
    expect(tl.filter((p) => p.t < T).pop()!.stopped).toBe(true);
    const first = tl.find((p) => p.t >= T && p.travel)!;
    expect(first.t - T).toBeLessThanOrEqual(10_000);
    expect(first.stopped).toBe(false);
    expect(tl.filter((p) => p.t >= first.t).some((p) => p.stopped)).toBe(false);
  });

  it('after GPS contradicts "stationary" its stop evidence is ignored for 30 s', () => {
    const events = [...ride, ...osSays(30_000, 100_000, 'stationary'), ...standing(T, 60, { vib: 0.06 })];
    expect(unlockAfter(events, T)).toBeGreaterThan(25);
  });

  it('"in a vehicle" with GPS still stops by the GPS path, no later and no less sure', () => {
    const base = [...ride, ...standing(T, 90)];
    const os = [...base, ...osSays(0, T + 90_000, 'automotive')];
    expect(unlockAfter(os, T)).toBe(unlockAfter(base, T));
    expect(replay(os).pop()!.confidence).toBe(replay(base).pop()!.confidence);
  });

  /** Walking at 4 km/h from a standing start, the step counter firing too. */
  const walk = [...standing(0, T / 1000), ...rolling(T, 20, 4, { vib: 0.3 }).map((e): Evidence => (e.k === 'shake' ? { ...e, stepHz: 2 } : e)),
    ...Array.from({ length: 20 }, (_, i): Evidence => ({ k: 'steps', t: T + i * 1000 + 2 }))];
  const footAfter = (events: Evidence[]) => (replay(events).find((p) => p.t >= T && p.state === 'on_foot')!.t - T) / 1000;

  it('walking seen by the OS and the steps is on foot within 4 s, and steps do not overwrite the OS reading', () => {
    const events = [...walk, ...osSays(T, T + 20_000, 'walking')];
    expect(footAfter(events)).toBeLessThanOrEqual(4);
    expect(footAfter(walk)).toBeGreaterThan(5);
    const end = [...events].sort((a, b) => a.t - b.t).reduce(stepFusion, initialFusion);
    expect(end.os?.activity).toBe('walking');
    expect(end.steps).toBeGreaterThan(T);
  });

  it('cycling, which Android says of a motorbike, is never on foot', () => {
    const tl = replay([...walk, ...osSays(0, T + 20_000, 'cycling', 0.8)]);
    expect(tl.some((p) => p.state === 'on_foot')).toBe(false);
  });

  it('an unsure "stationary" (under 0.5) does not shorten anything', () => {
    const base = [...ride, ...standing(T, 60, { vib: 0.06 })];
    expect(unlockAfter([...base, ...osSays(T + 4000, T + 60_000, 'stationary', 0.33)], T)).toBe(unlockAfter(base, T));
  });

  it('with no GPS, "stationary" and a calm phone are not a stop at once', () => {
    const lost = Array.from({ length: 30 }, (_, i): Evidence => ({ k: 'shake', t: T + i * 2000, vib: 0.005, stepHz: 0 }));
    expect(unlockAfter([...ride, ...lost, ...osSays(T, T + 60_000, 'stationary')], T)).toBeGreaterThanOrEqual(25);
  });

  // A tunnel or an underpass: fixes freeze on one spot with no speed reading while "stationary" is stale. Position alone proves nothing then.
  it.each([30, 50])('frozen %s m fixes with no speed reading and a stale "stationary" stay moving', (acc) => {
    const frozen = standing(T, 60, { vib: 0.06, acc, wander: 0 }).map((e): Evidence => (e.k === 'gps' ? { ...e, speed: -1 } : e));
    expect(everStopped([...ride, ...frozen, ...osSays(T, T + 60_000, 'stationary')], T)).toBe(false);
  });

  it('riding on 30 m fixes that carry a speed is not stopped by a stale "stationary"', () => {
    expect(everStopped([...rolling(0, 90, 20, { acc: 30 }), ...osSays(0, 90_000, 'stationary')])).toBe(false);
  });

  it('riding on 30 m fixes with no speed reading from the phone is not stopped either', () => {
    const blind = rolling(0, 90, 15, { acc: 30 }).map((e): Evidence => (e.k === 'gps' ? { ...e, speed: null } : e));
    expect(everStopped([...blind, ...osSays(0, 90_000, 'stationary')])).toBe(false);
  });

  // With no speed reading most fixes read 0 (still inside the drift radius), so the median alone looks like standing.
  it.each([[15, 22], [15, 25], [10, 20], [8, 16]])('riding %s km/h on %s m fixes with no speed reading: the OS makes it no more "stopped" than without', (kmh, acc) => {
    const blind = rolling(0, 90, kmh, { acc, vib: 0.06 }).map((e): Evidence => (e.k === 'gps' ? { ...e, speed: null } : e));
    expect(everStopped(blind)).toBe(false);
    expect(everStopped([...blind, ...osSays(0, 90_000, 'stationary')])).toBe(false);
  });

  // Poor fixes widen what counts as drift; that must not let a creeping bike through.
  it.each([[4.5, 22, 0.06], [4.5, 28, 0.06], [6, 30, 0.06]])('creeping at %s km/h on %s m fixes is not stopped by the OS either', (kmh, acc, vib) => {
    for (const speed of [kmh / 3.6, null]) {
      const creep = rolling(0, 90, kmh, { acc, vib }).map((e): Evidence => (e.k === 'gps' ? { ...e, speed } : e));
      if (!everStopped(creep, 20_000)) expect(everStopped([...creep, ...osSays(0, 90_000, 'stationary')], 20_000)).toBe(false);
    }
  });

  it('a stationary phone that is not in a vehicle is parked after a minute rather than two', () => {
    const events = [...ride, ...standing(T, 90), ...osSays(T + 4000, T + 90_000, 'stationary')];
    expect(replay(events).pop()!.state).toBe('stopped_parked');
    const inVehicle = [...ride, ...standing(T, 90), ...osSays(T + 4000, T + 90_000, 'stationary', 1, true)];
    expect(replay(inVehicle).pop()!.state).toBe('stopped_brief');
  });

  // A ride left unfinished: the history says the phone has been still for a while, so the first fix is enough, speed reading or not.
  it.each([[40_000, true], [10_000, false]])('history of "stationary" for %s ms: the first still fix unlocks = %s', (held, unlocks) => {
    const m = createMotionStore();
    m.getState().feedOs({ t: 100_000, activity: 'stationary', conf: 1, since: 100_000 - held });
    m.getState().feed({ t: 100_500, lat: 12, lng: 77, speed: -1, acc: 8 });
    expect(m.getState().stopped).toBe(unlocks);
  });

  it('re-emitted OS readings alone do not keep a stop alive once GPS and shaking go quiet', () => {
    const tl = run([...standing(0, 20), ...osSays(0, 60_000, 'stationary')]);
    expect(tl.filter((p) => p.t >= 26_000).some((p) => p.stopped)).toBe(false);
  });
});

describe('summariseWindow', () => {
  const win = (f: (i: number) => number, hz = 20, secs = 2) => Array.from({ length: hz * secs }, (_, i) => ({ t: (i / hz) * 1000, x: 0, y: 0, z: 1 + f(i / hz) }));
  it('a still phone has no spread', () => expect(summariseWindow(win(() => 0)).vib).toBeCloseTo(0, 5));
  it('a walking rhythm at 2 steps a second is seen as steps', () => {
    const r = summariseWindow(win((t) => 0.35 * Math.sin(2 * Math.PI * 2 * t)));
    expect(r.vib).toBeGreaterThan(0.15);
    expect(r.stepHz).toBeGreaterThan(1.5);
    expect(r.stepHz).toBeLessThan(2.5);
  });
  it('small fast engine vibration is shaking but not steps', () => {
    const r = summariseWindow(win((t) => 0.06 * Math.sin(2 * Math.PI * 9 * t)));
    expect(r.vib).toBeGreaterThan(0.03);
    expect(r.stepHz).toBe(0);
  });
  it('too few samples say nothing', () => expect(summariseWindow([])).toEqual({ vib: 0, stepHz: 0 }));
});
