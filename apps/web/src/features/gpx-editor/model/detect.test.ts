// @vitest-environment node
import { describe, expect, it } from "vitest";
import { line, type P } from "@/lib/gpx/fixtures";
import { detectEndDrift, findSpikes, indexAtKm, nearestIndex } from "./detect";
import { removePoints } from "./edits";
import { snapshotOf } from "./fixtures";
import { buildView } from "./view";

const t0 = Date.parse("2026-01-01T00:00:00Z");
const view = (points: P[]) => buildView(snapshotOf(points));
/** `n` fixes jittering about 11 m around a spot, `spreadM` apart. */
const parked = (n: number, lat: number, spread = 0.0001) => Array.from({ length: n }, (_, i) => ({ lat: lat + (i % 2) * spread, lon: 76.1 + (i % 3) * 0.00003 }));
const timed = (points: P[], seconds: number[]) => points.map((p, i) => ({ ...p, time: t0 + seconds[i]! * 1000 }));

describe("detectEndDrift", () => {
  const ride = line(40, { lat: 11.601, lon: 76.1 });

  it("finds jitter at both ends", () => {
    const points = [...parked(10, 11.6), ...ride, ...parked(10, 11.642)];
    const r = detectEndDrift(view(points));
    expect(r.start!.toIndex).toBe(9);
    expect(r.start!.km).toBeGreaterThan(0.08);
    expect(r.end!.fromIndex).toBe(50);
    expect(r.end!.km).toBeGreaterThan(0.08);
  });

  it("finds slow wandering beyond 30 m when the file has times", () => {
    // 60 m back and forth, once a minute: under 2 km/h.
    const wander = parked(8, 11.6, 0.00055);
    const points = timed([...wander, ...ride], [...wander.map((_, i) => i * 120), ...ride.map((_, i) => 960 + i * 10)]);
    expect(detectEndDrift(view(points)).start!.toIndex).toBeGreaterThanOrEqual(6);
  });

  it("suggests nothing for a clean ride, however densely recorded", () => {
    expect(detectEndDrift(view(line(100)))).toEqual({});
    expect(detectEndDrift(view(line(500, undefined, { step: 0.00005, time: (i) => t0 + i * 1000 })))).toEqual({});
  });

  it("does not mistake a long recording pause for drift", () => {
    const points = timed(line(10, undefined, { step: 0.004 }), [0, 3600, ...Array.from({ length: 8 }, (_, i) => 3640 + i * 40)]);
    expect(detectEndDrift(view(points))).toEqual({});
  });
});

describe("findSpikes", () => {
  const spikes = (points: P[]) => findSpikes(view(points));
  const base = line(60);
  const with_ = (at: number, ...extra: P[]) => [...base.slice(0, at), ...extra, ...base.slice(at)];

  it("finds nothing in a clean track", () => expect(spikes(base)).toEqual([]));
  it("finds a far jump that comes back", () => expect(spikes(with_(20, { lat: 12, lon: 76.1 }, { lat: 12.001, lon: 76.1 }))).toEqual([20, 21]));
  it("finds an out-and-back of more than 200 m", () => expect(spikes(with_(20, { lat: 11.62, lon: 76.104 }))).toEqual([20]));
  it("finds a bad first and last fix", () => expect(spikes(with_(0, { lat: 12, lon: 76.1 }).concat({ lat: 12, lon: 77 }))).toEqual([0, 61]));
  it("finds an impossible speed", () => {
    const points = line(30, undefined, { step: 0.0001, time: (i) => t0 + i * 1000 });
    points[10] = { ...points[10]!, lat: points[10]!.lat + 0.0015 };
    expect(spikes(points)).toEqual([10]);
  });
  it("leaves a real gap alone", () => expect(spikes([...line(30), ...line(30, { lat: 11.8, lon: 76.1 })])).toEqual([]));
  it("gives indices that remove cleanly", () => {
    const s = snapshotOf(with_(20, { lat: 12, lon: 76.1 }));
    expect(findSpikes(buildView(removePoints(s, findSpikes(buildView(s)))))).toEqual([]);
  });
});

describe("nearestIndex and indexAtKm", () => {
  it("finds the closest point and says how far it is", () => {
    const r = nearestIndex(view(line(11)), { lat: 11.6031, lon: 76.1 });
    expect(r.index).toBe(3);
    expect(r.distanceM).toBeCloseTo(11, 0);
  });

  it("rounds to the closest distance and clamps", () => {
    const cum = Float64Array.from([0, 1, 2, 4]);
    expect([-1, 0, 0.4, 0.6, 2.9, 3.1, 9].map((k) => indexAtKm(cum, k))).toEqual([0, 0, 0, 1, 2, 3, 3]);
    expect(indexAtKm([], 1)).toBe(-1);
  });
});
