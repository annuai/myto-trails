import { describe, expect, it } from 'vitest';
import { GAP_MS, initialRotation, sideDown, stepRotation, type Side } from './rideOrientation';

type V = [number, number, number];
/** Gravity as the phone reads it (g, pointing up) when stood on a side: `deg` from upright portrait towards the right landscape. */
const at = (deg: number, mag = 1): V => [mag * Math.sin((deg * Math.PI) / 180), mag * Math.cos((deg * Math.PI) / 180), 0];

/** A repeatable stream of normally distributed numbers, so a noisy trace is the same on every run. */
function noise(seed: number) {
  let s = seed * 7919 + 13;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

type Trace = { seconds: number; g: (t: number) => V; moving?: boolean; autoRotate?: boolean; sigma?: number; hz?: number; seed?: number; start?: Side };

/** Runs a trace through the detector and returns every change of side, with when it happened. */
function turns({ seconds, g, moving = false, autoRotate = true, sigma = 0.05, hz = 10, seed = 1, start = 'PORTRAIT_UP' }: Trace) {
  const n = noise(seed);
  let state = initialRotation(start);
  let side: Side = start;
  const out: { t: number; side: Side }[] = [];
  for (let t = 0; t <= seconds * 1000; t += 1000 / hz) {
    const [x, y, z] = g(t);
    const r = stepRotation(state, { t, x: x + sigma * n(), y: y + sigma * n(), z: z + sigma * n(), moving, autoRotate });
    state = r.state;
    if (r.side !== side) { side = r.side; out.push({ t, side }); }
  }
  return out;
}

/** Upright until 2 s, then turned to the right landscape over 0.3 s, as a hand or a rotating holder does. */
const TURN_AT = 2000;
const turned = (t: number) => at(90 * Math.min(1, Math.max(0, (t - TURN_AT) / 300)));
const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);

describe('which side is down', () => {
  // The signs decide which landscape is drawn: swapped, the screen turns upside down in the rider's holder.
  it.each<[V, Side | undefined]>([
    [[0, 1, 0], 'PORTRAIT_UP'],
    [[1, 0, 0], 'LANDSCAPE_RIGHT'],
    [[-1, 0, 0], 'LANDSCAPE_LEFT'],
    [[0, -1, 0], undefined],
    [at(29), 'PORTRAIT_UP'],
    [at(45), undefined],
    [at(61), 'LANDSCAPE_RIGHT'],
    [[0, 0.3, 0.95], undefined],
    [[0, 0.3, -0.95], undefined],
    [[0, 0, 0], undefined],
  ])('%j reads as %s', (g, side) => {
    expect(sideDown({ x: g[0], y: g[1], z: g[2] })).toBe(side);
  });
});

describe('when the screen turns', () => {
  it('a 0.6 s bump that throws the phone to 70 degrees does not turn it', () => {
    const g = (t: number) => (t >= 2000 && t < 2600 ? at(70, t % 200 ? 1.9 : 0.2) : at(0));
    for (const moving of [false, true]) expect(turns({ seconds: 8, g, moving })).toEqual([]);
  });

  it('a turn by hand while stopped is followed about 0.7 s after the phone settles', () => {
    for (const seed of SEEDS) {
      const [first, ...rest] = turns({ seconds: 8, g: turned, seed });
      expect(rest).toEqual([]);
      expect(first!.side).toBe('LANDSCAPE_RIGHT');
      expect(first!.t - TURN_AT).toBeGreaterThanOrEqual(700);
      expect(first!.t - TURN_AT).toBeLessThanOrEqual(1500);
    }
  });

  it('a turn in a holder while moving waits longer than 1.5 s and has happened by 3 s', () => {
    for (const seed of SEEDS) {
      const [first, ...rest] = turns({ seconds: 8, g: turned, moving: true, seed });
      expect(rest).toEqual([]);
      expect(first!.t - TURN_AT).toBeGreaterThan(1500);
      expect(first!.t - TURN_AT).toBeLessThanOrEqual(3000);
    }
  });

  it('turns to the other landscape and back upright', () => {
    const g = (t: number) => (t < 2000 ? at(0) : t < 6000 ? at(-90) : at(0));
    expect(turns({ seconds: 10, g }).map((x) => x.side)).toEqual(['LANDSCAPE_LEFT', 'PORTRAIT_UP']);
  });

  it('jolts every second hold the turn back until they stop', () => {
    const g = (t: number) => (t > TURN_AT && t < 8000 && t % 1000 === 0 ? at(90, 2) : turned(t));
    const [first] = turns({ seconds: 14, g, moving: true });
    expect(first!.t).toBeGreaterThanOrEqual(9000);
    expect(first!.t).toBeLessThanOrEqual(11_000);
  });

  // A running engine shakes the bars. Limits that reset on ordinary vibration would mean the screen never turns on a ride.
  it.each([10, 5])('still follows a holder turn through engine vibration at %i samples a second', (hz) => {
    const waits = SEEDS.map((seed) => (turns({ seconds: 40, g: turned, moving: true, sigma: 0.2, hz, seed })[0]?.t ?? Infinity) - TURN_AT).sort((a, b) => a - b);
    expect(waits[25]!).toBeLessThanOrEqual(4000);
    expect(waits[45]!).toBeLessThanOrEqual(8000);
  });

  it('heavy vibration alone turns nothing, upright or flat', () => {
    for (const g of [at(0), at(90), [0, 0, 1] as V]) {
      const start: Side = g[0] > 0.5 ? 'LANDSCAPE_RIGHT' : 'PORTRAIT_UP';
      for (const seed of SEEDS) expect(turns({ seconds: 60, g: () => g, sigma: 0.35, seed, start })).toEqual([]);
    }
  });

  it('a phone lying flat in a tank bag never turns it', () => {
    // Tilted a little this way and that as the bike pitches and leans.
    const g = (t: number): V => [0.4 * Math.sin(t / 1300), 0.4 * Math.cos(t / 1700), 0.95];
    for (const moving of [false, true]) expect(turns({ seconds: 60, g, moving, sigma: 0.1, start: 'LANDSCAPE_LEFT' })).toEqual([]);
  });

  it('never turns while the phone\'s auto-rotate is off', () => {
    expect(turns({ seconds: 20, g: turned, autoRotate: false })).toEqual([]);
  });

  it('a turn and back within the hold does nothing', () => {
    const g = (t: number) => (t >= 2000 && t < 2800 ? at(90) : at(0));
    for (const moving of [false, true]) expect(turns({ seconds: 8, g, moving })).toEqual([]);
  });

  it('hard braking turns nothing, with the phone upright or flat with a side forward', () => {
    const braking = (rest: V, push: V) => (t: number): V => (t >= 2000 && t < 12_000 ? [rest[0] + push[0], rest[1] + push[1], rest[2] + push[2]] : rest);
    expect(turns({ seconds: 15, g: braking([0, 1, 0], [0, 0, 0.4]) })).toEqual([]);
    expect(turns({ seconds: 15, g: braking([0, 0, 1], [0.4, 0, 0]) })).toEqual([]);
  });

  // In a balanced corner the pull stays along the bike's own upright, however far it leans.
  it('a 45 degree lean through a corner turns nothing', () => {
    const g = (t: number): V => at(0, t >= 2000 && t < 12_000 ? Math.SQRT2 : 1);
    expect(turns({ seconds: 15, g, moving: true })).toEqual([]);
  });

  it('a gap in the samples starts the wait again', () => {
    let state = initialRotation('PORTRAIT_UP');
    const step = (t: number) => { const r = stepRotation(state, { t, x: 1, y: 0, z: 0, moving: false, autoRotate: true }); state = r.state; return r.side; };
    for (let t = 0; t <= 600; t += 100) expect(step(t)).toBe('PORTRAIT_UP');
    const back = 600 + GAP_MS + 100;
    for (let t = back; t < back + 700; t += 100) expect(step(t)).toBe('PORTRAIT_UP');
    expect(step(back + 700)).toBe('LANDSCAPE_RIGHT');
  });
});
