import { describe, expect, it } from 'vitest';
import type { LatLng } from './geo';
import {
  ahead, arrivalRadius, countdownSec, dayProgress, dayWaypoints, followingStop, isLegMarker, legTo, legWaypoint, nextStop,
  restoreArrival, restorePrompt, startArrival, stepArrival, stepLegPrompt, viaPassed,
  type ArrivalInput, type ArrivalState, type LegEvent, type LegPrompt, type LegStop, unplacedTrail } from './legs';

const S = 1000;
/** Metres in a degree, on the same sphere `haversine` uses. */
const M_PER_DEG = (6_371_000 * Math.PI) / 180;
/** A point `north` and `east` metres from an origin near Bengaluru. */
const at = (north: number, east = 0): LatLng => ({ lat: 12 + north / M_PER_DEG, lng: 77 + east / (M_PER_DEG * Math.cos((12 * Math.PI) / 180)) });
const stop = (id: string, north?: number, o: Partial<LegStop> = {}, east = 0): LegStop => ({ id, name: id.toUpperCase(), ...(north === undefined ? {} : { point: at(north, east) }), ...o });

/** One second of riding: where the rider is (metres north), and what the motion state says. */
type Tick = { t: number; n?: number; e?: number; acc?: number; stopped?: boolean; paused?: boolean; posAt?: number };
function run(ticks: Tick[], target: LegStop | undefined, next?: LegStop, extra: Partial<ArrivalInput> = {}, from: ArrivalState = startArrival) {
  let state = from;
  const events: [number, string][] = [];
  for (const k of ticks) {
    const r = stepArrival(state, {
      now: k.t * S, ...(k.n === undefined ? {} : { pos: at(k.n, k.e), posAt: (k.posAt ?? k.t) * S }),
      accM: k.acc ?? 10, stopped: !!k.stopped, paused: !!k.paused, target, next, ...extra,
    });
    state = r.state;
    if (r.event) events.push([k.t, r.event]);
  }
  return { state, events };
}
/** Fixes every 10 s going from `a` to `b` metres north, `step` metres apart. */
const ride = (t0: number, a: number, b: number, step = 100): Tick[] => {
  const n = Math.ceil(Math.abs(b - a) / step);
  return Array.from({ length: n + 1 }, (_, i) => ({ t: t0 + i * 10, n: a + ((b - a) * i) / n }));
};

describe('arrivalRadius', () => {
  it.each([[undefined, 75], [0, 75], [10, 75], [37.5, 75], [50, 100], [75, 150], [500, 150]])('accuracy %s gives %s m', (acc, r) => {
    expect(arrivalRadius(acc)).toBe(r);
  });
});

describe('stepArrival: arriving', () => {
  const b = stop('b', 5000);
  const c = stop('c', 20_000);
  const cases: [string, Tick[], [number, string][]][] = [
    ['inside the radius, stopped 45 s', [{ t: 0, n: 4000 }, { t: 100, n: 4950, stopped: true }, { t: 144, n: 4950, stopped: true }, { t: 145, n: 4950, stopped: true }], [[145, 'arrived']]],
    ['stopped 44 s then riding on', [{ t: 0, n: 4000 }, { t: 100, n: 4950, stopped: true }, { t: 144, n: 4950, stopped: true }, { t: 150, n: 4960 }, { t: 160, n: 4950, stopped: true }, { t: 200, n: 4950, stopped: true }], []],
    ['paused inside the radius', [{ t: 0, n: 4000 }, { t: 100, n: 4960, paused: true }], [[100, 'arrived']]],
    ['paused outside the radius', [{ t: 0, n: 4000 }, { t: 100, n: 4800, paused: true }, { t: 500, n: 4800, paused: true }], []],
    ['within 300 m, stopped 3 min', [{ t: 0, n: 4000 }, { t: 100, n: 4750, stopped: true }, { t: 279, n: 4750, stopped: true }, { t: 280, n: 4750, stopped: true }], [[280, 'arrived']]],
    ['350 m away, stopped for ever', [{ t: 0, n: 4000 }, { t: 100, n: 4650, stopped: true }, { t: 900, n: 4650, stopped: true }], []],
    ['a poor fix widens the radius', [{ t: 0, n: 4000 }, { t: 100, n: 4870, acc: 70, paused: true }], [[100, 'arrived']]],
    ['an unusably poor fix says nothing', [{ t: 0, n: 4000 }, { t: 100, n: 4990, acc: 400, paused: true }], []],
    ['parked indoors: later fixes are unusable, the last good one still counts', [{ t: 0, n: 4000 }, { t: 100, n: 4960, stopped: true }, { t: 150, n: 4000, acc: 900, stopped: true }], [[150, 'arrived']]],
    ['no new fix at all while parked (ticks only)', [{ t: 0, n: 4000 }, { t: 100, n: 4960, stopped: true }, { t: 150, stopped: true }], [[150, 'arrived']]],
    ['said once, not again while still parked', [{ t: 0, n: 4000 }, { t: 100, n: 4960, paused: true }, { t: 101, n: 4960, paused: true }, { t: 300, n: 4960, stopped: true }], [[100, 'arrived']]],
  ];
  it.each(cases)('%s', (_, ticks, want) => {
    expect(run(ticks, b, c).events).toEqual(want);
  });

  it('only the current target counts: stopping at another place does nothing', () => {
    expect(run([{ t: 0, n: 4000 }, { t: 100, n: 20_000 - 15_000, stopped: true }, { t: 400, n: 5000, stopped: true }], c).events).toEqual([]);
  });
  it('does nothing and forgets everything with no target or a target without a point', () => {
    const near = run([{ t: 0, n: 4950, stopped: true }], b, c).state;
    expect(run([{ t: 100, n: 4950, stopped: true }], undefined, undefined, {}, near)).toEqual({ state: startArrival, events: [] });
    expect(run([{ t: 100, n: 4950, paused: true }], stop('x'), undefined, {}, near).events).toEqual([]);
  });
  it('starts the stop clock afresh when the target changes', () => {
    const d = stop('d', 5020);
    const first = run([{ t: 0, n: 4950, stopped: true }, { t: 45, n: 4950, stopped: true }], b, d);
    expect(first.events).toEqual([[45, 'arrived']]);
    expect(run([{ t: 46, n: 4950, stopped: true }, { t: 80, n: 4950, stopped: true }, { t: 91, n: 4950, stopped: true }], d, c, {}, first.state).events).toEqual([[91, 'arrived']]);
  });
  it('a trail or GPX start counts the moment the rider is inside the radius, moving or not', () => {
    expect(run([...ride(0, 4000, 5000)], stop('t', 5000, { line: {} }), c).events).toEqual([[100, 'arrived']]);
  });
  it('a pass-through place counts within 300 m, with no stop', () => {
    expect(run(ride(0, 4000, 5000), stop('v', 5000, { via: true })).events).toEqual([[70, 'arrived']]);
  });
});

describe('stepArrival: riding past', () => {
  // 10 m off the 100 m fix spacing, so no check lands exactly on a threshold.
  const b = stop('b', 5010);
  const c = stop('c', 20_000);
  it('asks once, 1 km closer to the next place, confirmed by a second fix', () => {
    // Fixes about 147 m apart. First near fix 4765; 1 km closer to the next place is first met at 5794 (t 190); t 200 confirms.
    expect(run(ride(0, 3000, 8000, 150), b, c).events).toEqual([[200, 'passed']]);
  });
  it('does not ask a rider who never came within 300 m', () => {
    expect(run(ride(0, 3000, 8000).map((k) => ({ ...k, e: 400 })), b, c).events).toEqual([]);
  });
  it('asks when the closest approach was between the radius and 300 m', () => {
    expect(run(ride(0, 3000, 8000).map((k) => ({ ...k, e: 250 })), b, c).events.map((e) => e[1])).toEqual(['passed']);
  });
  it('does not ask a rider who came near and went back away from the next place', () => {
    expect(run([...ride(0, 3000, 4900), ...ride(200, 4900, 1000)], b, c).events).toEqual([]);
  });
  it('for the last place, asks 1 km further from it', () => {
    const r = run(ride(0, 3000, 8000), b);
    expect(r.events).toEqual([[320, 'passed']]); // 1 km past the closest point (10 m off) is first met at 6100 (t 310); the next fix confirms
  });
  it('for two places close together, falls back to 1 km further from the target', () => {
    expect(run(ride(0, 3000, 8000), b, stop('d', 5200)).events.map((e) => e[1])).toEqual(['passed']);
  });
  it('can be asked again after the rider comes back near', () => {
    const r = run([...ride(0, 3000, 7000), ...ride(500, 7000, 4900), ...ride(800, 4900, 7000)], b, c);
    expect(r.events.map((e) => e[1])).toEqual(['passed', 'passed']);
  });
  it('one wild fix cannot pass a place', () => {
    expect(run([{ t: 0, n: 4000 }, { t: 10, n: 4900 }, { t: 11, n: 12_000 }, { t: 12, n: 4905 }, { t: 13, n: 4910 }], b, c).events).toEqual([]);
  });
  it('one wild fix cannot arrive at a place', () => {
    expect(run([{ t: 0, n: 0 }, { t: 1, n: 5000, paused: true }, { t: 2, n: 20 }], b, c).events).toEqual([]);
  });
  it('the same wild fix repeated by ticks is still one fix', () => {
    expect(run([{ t: 0, n: 0 }, { t: 1, n: 5000, paused: true }, { t: 2, n: 5000, posAt: 1, paused: true }], b, c).events).toEqual([]);
  });
  it('believes a far position once a second fix agrees (a tunnel, or a bad first fix)', () => {
    expect(run([{ t: 0, n: 0 }, { t: 1, n: 5000, paused: true }, { t: 2, n: 5005, paused: true }], b, c).events).toEqual([[2, 'arrived']]);
  });
  it('a single qualifying fix repeated by ticks does not confirm a pass', () => {
    const near = run(ride(0, 3000, 5200), b, c).state;
    expect(run([{ t: 300, n: 6500 }, { t: 301, n: 6500, posAt: 300 }, { t: 302, n: 6500, posAt: 300 }], b, c, {}, near).events).toEqual([]);
  });
  it('ignores a fix older than the one already seen', () => {
    const near = run(ride(0, 3000, 5200), b, c).state;
    expect(run([{ t: 300, n: 5200, posAt: 1, paused: true }], b, c, {}, near).state.fix).toEqual(near.fix);
  });
});

describe('stepArrival: the ride starts inside a place', () => {
  const home = stop('home', 0);
  const c = stop('c', 20_000);
  it('a first place with more to follow counts at once, so nothing asks to skip it', () => {
    expect(run([{ t: 0, n: 10 }], home, c, { atStart: true }).events).toEqual([[0, 'arrived']]);
  });
  it('a loop ending at the start does not arrive until the rider has been 1 km away', () => {
    const ticks: Tick[] = [{ t: 0, n: 10, stopped: true }, { t: 300, n: 10, stopped: true, paused: true }, ...ride(310, 10, 2000), ...ride(600, 2000, 0)];
    ticks.push({ t: 900, n: 0, paused: true });
    const r = run(ticks, home, undefined, { atStart: true });
    expect(r.events).toEqual([[900, 'arrived']]);
  });
  it('and does not ask to skip it while the rider leaves', () => {
    expect(run(ride(0, 0, 5000), home, undefined, { atStart: true }).events).toEqual([]);
  });
  it('a loop trail that ends at its start asks about the line at once', () => {
    expect(run([{ t: 0, n: 10 }], stop('t', 0, { line: {} }), undefined, { atStart: true }).events).toEqual([[0, 'arrived']]);
  });
  it('away from the start, the first place behaves like any other', () => {
    expect(run([{ t: 0, n: 3000 }], home, c, { atStart: true }).events).toEqual([]);
  });
  it('a place picked mid-ride where the rider stands is not arrived on sight', () => {
    expect(run([{ t: 0, n: 10 }], home, c).events).toEqual([]);
  });
  it('waits for the first usable fix', () => {
    expect(run([{ t: 0, n: 10, acc: 800 }, { t: 5, n: 12 }], home, c, { atStart: true }).events).toEqual([[5, 'arrived']]);
  });
});

describe('stepArrival: app restarted', () => {
  it('keeps what it knew about the approach but starts the stop clock again', () => {
    const b = stop('b', 5000);
    const before = run([{ t: 0, n: 4000 }, { t: 100, n: 4950, stopped: true }], b, stop('c', 20_000)).state;
    const after = restoreArrival(JSON.parse(JSON.stringify(before)) as ArrivalState);
    expect(after.near).toBe(true);
    expect(run([{ t: 5000, n: 4950, stopped: true }], b, undefined, {}, after).events).toEqual([]);
    expect(run([{ t: 5000, n: 4950, stopped: true }, { t: 5045, n: 4950, stopped: true }], b, undefined, {}, after).events).toEqual([[5045, 'arrived']]);
  });
  it('survives being saved as JSON before any approach', () => {
    const s = run([{ t: 0, n: 0 }], stop('b', 5000)).state;
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('day progress', () => {
  const day = [stop('a', 0), stop('v1', 1000, { via: true }), stop('b', 2000), stop('name-only'), stop('v2', 3000, { via: true }), stop('c', 4000), stop('v3', 5000, { via: true }), stop('v4', 6000, { via: true })];
  const w = (stopId: string, leg: 'arrived' | 'skipped' | 'reopened') => ({ stopId, leg });
  const leg = (r: ReturnType<typeof nextStop>) => r && { target: r.target.id, via: r.via.map((s) => s.id) };

  it('takes the latest event for each stop of the day, ignoring other waypoints', () => {
    expect(dayProgress(day, [w('a', 'arrived'), { }, w('b', 'skipped'), w('b', 'reopened'), w('c', 'skipped'), w('zzz', 'arrived')]))
      .toEqual({ a: 'arrived', b: 'reopened', c: 'skipped' });
  });
  it('orders waypoints by the ride they belong to, whatever order the rides arrive in', () => {
    const rides = [{ startedAt: 200, waypoints: [w('a', 'reopened')] }, { startedAt: 100, waypoints: [w('a', 'skipped')] }];
    expect(dayProgress(day, dayWaypoints(rides))).toEqual({ a: 'reopened' });
  });

  const cases: [string, Parameters<typeof dayProgress>[1], { target: string; via: string[] } | null][] = [
    ['nothing done', [], { target: 'a', via: [] }],
    ['the pass-through places before the next destination come with it', [w('a', 'arrived')], { target: 'b', via: ['v1'] }],
    ['a pass-through place already ridden is left out', [w('a', 'arrived'), w('v1', 'arrived')], { target: 'b', via: [] }],
    ['places without a point are stepped over', [w('a', 'arrived'), w('b', 'skipped')], { target: 'c', via: ['v2'] }],
    ['a reopened place is offered again, in day order', [w('a', 'arrived'), w('b', 'skipped'), w('c', 'arrived'), w('b', 'reopened')], { target: 'b', via: ['v1'] }],
    ['one left behind by Another place is still next', [w('a', 'arrived'), w('c', 'arrived')], { target: 'b', via: ['v1'] }],
    ['trailing pass-through places are followed once the destinations are done', [w('a', 'arrived'), w('b', 'arrived'), w('c', 'arrived')], { target: 'v3', via: [] }],
    ['everything done', [w('a', 'arrived'), w('b', 'arrived'), w('c', 'skipped'), w('v3', 'arrived'), w('v4', 'arrived')], null],
  ];
  it.each(cases)('nextStop: %s', (_, marks, want) => {
    expect(leg(nextStop(day, dayProgress(day, marks)))).toEqual(want);
  });
  it('an empty day or a day of names only has no next stop', () => {
    expect(nextStop([], {})).toBeNull();
    expect(nextStop([stop('n')], {})).toBeNull();
  });
  it('legTo gives a chosen place its own pass-through places only, even when it is done', () => {
    expect(leg(legTo(day, {}, 'c'))).toEqual({ target: 'c', via: ['v2'] });
    expect(leg(legTo(day, { c: 'arrived' }, 'c'))).toEqual({ target: 'c', via: ['v2'] });
    expect(leg(legTo(day, {}, 'v4'))).toEqual({ target: 'v4', via: [] });
    expect(legTo(day, {}, 'name-only')).toBeNull();
    expect(legTo(day, {}, 'zzz')).toBeNull();
  });
  it('followingStop is the next pending destination after the target, else one left behind', () => {
    expect(followingStop(day, {}, 'a')?.id).toBe('b');
    expect(followingStop(day, { b: 'skipped' }, 'a')?.id).toBe('c');
    expect(followingStop(day, { a: 'arrived' }, 'c')?.id).toBe('b');
    expect(followingStop(day, { a: 'arrived', b: 'arrived' }, 'c')).toBeUndefined();
  });
  it('ahead lists the destinations still to reach', () => {
    expect(ahead(day, { a: 'arrived', c: 'skipped' }).map((s) => s.id)).toEqual(['b']);
  });
  it('viaPassed takes pass-through places in order, within 300 m, on a usable fix', () => {
    const vias = [stop('v1', 1000, { via: true }), stop('v2', 1100, { via: true })];
    expect(viaPassed(vias, at(1350), 10)).toBeUndefined();
    expect(viaPassed(vias, at(1050), 10)?.id).toBe('v1');
    expect(viaPassed(vias, at(1000), 900)).toBeUndefined();
    expect(viaPassed([], at(1000), 10)).toBeUndefined();
  });
});

describe('leg waypoints', () => {
  it('records where the rider was, with the stop and what happened', () => {
    expect(legWaypoint(stop('b', 2000), 'arrived', at(1990))).toEqual({ name: 'B', ...at(1990), stopId: 'b', leg: 'arrived' });
  });
  it('falls back to the place itself, and gives nothing with neither', () => {
    expect(legWaypoint(stop('b', 2000), 'skipped')).toMatchObject(at(2000));
    expect(legWaypoint(stop('n'), 'skipped')).toBeUndefined();
  });
  it('hides skip and reopen markers from stories and exports', () => {
    expect([{ leg: 'arrived' }, { leg: 'skipped' }, { leg: 'reopened' }, {}].map((w) => isLegMarker(w as never))).toEqual([false, true, true, false]);
  });
});

describe('stepLegPrompt', () => {
  const idle: LegPrompt = { kind: 'idle' };
  type E = LegEvent extends infer T ? T extends LegEvent ? Omit<T, 'now'> : never : never;
  const play = (events: [number, E][], from: LegPrompt = idle) => {
    let state = from;
    const effects: string[] = [];
    for (const [t, e] of events) {
      const r = stepLegPrompt(state, { ...e, now: t * S } as LegEvent);
      state = r.state;
      for (const f of r.effects) effects.push(`${t} ${f.type}${'mark' in f ? ` ${f.mark}` : ''}${'stopId' in f ? ` ${f.stopId}` : ''}`);
    }
    return { state, effects };
  };
  const arrived: E = { type: 'arrived', stopId: 'a', nextId: 'b', riding: false };
  const tick = (riding: boolean): E => ({ type: 'tick', riding });
  const say = (answer: 'go' | 'another' | 'notNow' | 'yes' | 'no' | 'skip' | 'keep' | 'undo'): E => ({ type: 'answer', answer });

  const cases: [string, [number, E][], string[], LegPrompt['kind']][] = [
    ['arriving marks the place, and asks nothing while parked', [[0, arrived], [600, tick(false)]], ['0 mark arrived a', '0 clear'], 'waiting'],
    ['on resume it asks Off to B?', [[0, arrived], [60, { type: 'movedOff', riding: false }]], ['0 mark arrived a', '0 clear'], 'offTo'],
    ['resumed but not yet riding: no countdown', [[0, arrived], [60, { type: 'movedOff', riding: false }], [200, tick(false)]], ['0 mark arrived a', '0 clear'], 'offTo'],
    ['Go', [[0, arrived], [60, { type: 'movedOff', riding: false }], [61, say('go')]], ['0 mark arrived a', '0 clear', '61 go b'], 'idle'],
    ['unanswered while riding: Go after 10 s', [[0, arrived], [60, tick(true)], [69, tick(true)], [70, tick(true)]], ['0 mark arrived a', '0 clear', '70 go b'], 'idle'],
    ['resume while riding starts the countdown at once', [[0, arrived], [60, { type: 'movedOff', riding: true }], [70, tick(true)]], ['0 mark arrived a', '0 clear', '70 go b'], 'idle'],
    ['stopping again restarts the 10 s', [[0, arrived], [60, tick(true)], [65, tick(false)], [100, tick(true)], [109, tick(true)]], ['0 mark arrived a', '0 clear'], 'offTo'],
    ['a stopped rider is never sent off, however late', [[0, arrived], [60, tick(true)], [90, tick(false)]], ['0 mark arrived a', '0 clear'], 'offTo'],
    ['a long gap between fixes (locked phone) still goes', [[0, arrived], [60, tick(true)], [300, tick(true)]], ['0 mark arrived a', '0 clear', '300 go b'], 'idle'],
    ['a clock set backwards cannot stretch the countdown', [[0, arrived], [600, tick(true)], [100, tick(true)], [110, tick(true)]], ['0 mark arrived a', '0 clear', '110 go b'], 'idle'],
    ['not now', [[0, arrived], [60, { type: 'movedOff', riding: false }], [61, say('notNow')], [200, tick(true)]], ['0 mark arrived a', '0 clear'], 'idle'],
    ['not now also works before moving off', [[0, arrived], [1, say('notNow')], [200, tick(true)]], ['0 mark arrived a', '0 clear'], 'idle'],
    ['Another place: pick one; the offered one is left on the day, unmarked', [[0, arrived], [1, say('another')], [2, { type: 'pick', stopId: 'c' }]], ['0 mark arrived a', '0 clear', '2 go c'], 'idle'],
    ['Another place then riding off unanswered still goes to the offered one', [[0, arrived], [1, say('another')], [50, tick(true)], [60, tick(true)]], ['0 mark arrived a', '0 clear', '60 go b'], 'idle'],
    ['picking a done place reopens it', [[0, { type: 'pick', stopId: 'a', done: true }]], ['0 mark reopened a', '0 go a'], 'idle'],
    ['the last place: nothing to ask', [[0, { ...arrived, nextId: null } as E], [60, tick(true)], [90, tick(true)]], ['0 mark arrived a', '0 clear'], 'idle'],
    ['a pass-through place is marked silently', [[0, { type: 'arrived', stopId: 'v', nextId: 'b', via: true, riding: true }]], ['0 mark arrived v'], 'idle'],
    ['a trailing pass-through target moves on silently', [[0, { type: 'arrived', stopId: 'v', nextId: 'w', via: true, isTarget: true, riding: true }]], ['0 mark arrived v', '0 go w'], 'idle'],
    ['the last pass-through target just ends', [[0, { type: 'arrived', stopId: 'v', nextId: null, via: true, isTarget: true, riding: true }]], ['0 mark arrived v', '0 clear'], 'idle'],

    ['trail start asks about the line', [[0, { ...arrived, line: true } as E], [100, tick(false)]], ['0 mark arrived a', '0 clear'], 'showLine'],
    ['yes shows it, and waits for the line to finish', [[0, { ...arrived, line: true } as E], [1, say('yes')], [100, tick(true)]], ['0 mark arrived a', '0 clear', '1 showLine a'], 'idle'],
    ['riding in unanswered shows it after 10 s', [[0, { ...arrived, line: true, riding: true } as E], [9, tick(true)], [10, tick(true)]], ['0 mark arrived a', '0 clear', '10 showLine a'], 'idle'],
    ['parked there, it waits; then riding off shows it after 10 s', [[0, { ...arrived, line: true } as E], [300, tick(true)], [310, tick(true)]], ['0 mark arrived a', '0 clear', '310 showLine a'], 'idle'],
    ['no line: Off to the next place instead', [[0, { ...arrived, line: true } as E], [1, say('no')]], ['0 mark arrived a', '0 clear'], 'waiting'],
    ['a trail as the last place still asks', [[0, { ...arrived, line: true, nextId: null } as E], [1, say('no')]], ['0 mark arrived a', '0 clear'], 'idle'],

    ['riding past asks Skip A?', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [9, tick(true)]], [], 'skip'],
    ['unanswered for 10 s it skips and goes on, with Undo', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [10, tick(true)]], ['10 mark skipped a', '10 go b'], 'undo'],
    ['it skips even if the rider has since stopped', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [10, tick(false)]], ['10 mark skipped a', '10 go b'], 'undo'],
    ['Skip', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [2, say('skip')]], ['2 mark skipped a', '2 go b'], 'undo'],
    ['keep it', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [2, say('keep')], [30, tick(true)]], ['2 go a'], 'idle'],
    ['Undo brings it back', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [10, tick(true)], [39, say('undo')]], ['10 mark skipped a', '10 go b', '39 mark reopened a', '39 go a'], 'idle'],
    ['Undo closes after 30 s', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [10, tick(true)], [40, tick(true)], [41, say('undo')]], ['10 mark skipped a', '10 go b'], 'idle'],
    ['an Undo tapped late does nothing even before a tick', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [10, tick(true)], [41, say('undo')]], ['10 mark skipped a', '10 go b'], 'idle'],
    ['skipping the last place', [[0, { type: 'passed', stopId: 'a', nextId: null }], [10, tick(true)]], ['10 mark skipped a', '10 clear'], 'undo'],
    ['turning back and arriving beats the skip question', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [5, arrived], [20, tick(false)]], ['5 mark arrived a', '5 clear'], 'waiting'],
    ['asked twice, the first countdown stands', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [5, { type: 'passed', stopId: 'a', nextId: 'b' }], [10, tick(true)]], ['10 mark skipped a', '10 go b'], 'undo'],
    ['an offer (restart, line finished) asks Off to?', [[0, { type: 'offer', stopId: 'b', riding: true }], [10, tick(true)]], ['10 go b'], 'idle'],
    ['an offer does not talk over another question', [[0, { type: 'passed', stopId: 'a', nextId: 'b' }], [1, { type: 'offer', stopId: 'c', riding: true }]], [], 'skip'],
    ['answers to a question no longer showing are ignored', [[0, say('go')], [1, say('yes')], [2, say('skip')], [3, say('keep')], [4, say('undo')], [5, say('another')], [6, say('no')]], [], 'idle'],
  ];
  it.each(cases)('%s', (_, events, effects, kind) => {
    const r = play(events);
    expect(r.effects).toEqual(effects);
    expect(r.state.kind).toBe(kind);
  });

  it('Another place is flagged for the list, with the countdown held until the rider rides', () => {
    expect(play([[0, arrived], [1, say('another')]]).state).toEqual({ kind: 'offTo', stopId: 'b', deadline: null, choosing: true });
  });
  it('counts down in whole seconds', () => {
    const s = play([[0, arrived], [60, tick(true)]]).state;
    expect([countdownSec(s, 60 * S), countdownSec(s, 62.5 * S), countdownSec(s, 99 * S), countdownSec(idle, 0)]).toEqual([10, 8, 0, null]);
  });

  describe('app restarted mid-countdown', () => {
    const offTo: LegPrompt = { kind: 'offTo', stopId: 'b', deadline: 70 * S, choosing: true };
    const line: LegPrompt = { kind: 'showLine', stopId: 'a', nextId: 'b', deadline: 70 * S };
    const skip: LegPrompt = { kind: 'skip', stopId: 'a', nextId: 'b', deadline: 70 * S };
    const undo: LegPrompt = { kind: 'undo', stopId: 'a', until: 70 * S };
    const cases: [string, LegPrompt, number, LegPrompt][] = [
      ['Off to? gets a fresh countdown once riding', offTo, 500, { ...offTo, deadline: null, choosing: false }],
      ['so does the line question', line, 65, { ...line, deadline: null }],
      ['a recent skip question gets a fresh 10 s', skip, 90, { ...skip, deadline: 100 * S }],
      ['an old skip question is dropped, so nothing is skipped unseen', skip, 300, idle],
      ['an open Undo stays', undo, 60, undo],
      ['an expired Undo goes', undo, 80, idle],
      ['waiting stays', { kind: 'waiting', stopId: 'b' }, 9999, { kind: 'waiting', stopId: 'b' }],
      ['idle stays', idle, 0, idle],
    ];
    it.each(cases)('%s', (_, p, now, want) => {
      expect(restorePrompt(p, now * S)).toEqual(want);
    });
  });
});

describe('unplacedTrail', () => {
  const bare = { id: 'x', name: 'Loop', line: { kind: 'trail', slug: 'l' } };
  it('is the planned trail of the day with no start to ride to, until it is done', () => {
    expect(unplacedTrail([bare], {}, 'l')).toBe(bare);
    expect(unplacedTrail([bare], { x: 'arrived' }, 'l')).toBeUndefined();
    expect(unplacedTrail([bare], {}, 'other')).toBeUndefined();
    expect(unplacedTrail([{ ...bare, point: { lat: 1, lng: 2 } }], {}, 'l')).toBeUndefined();
  });
});
