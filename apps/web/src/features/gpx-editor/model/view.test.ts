// @vitest-environment node
import { describe, expect, it } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import { readiness } from "@/lib/gpx/rules";
import { extend, initialSnapshot, removeRange, reverse, setSimplify, setTrim } from "./edits";
import { snapshotOf } from "./fixtures";
import type { SourceTrack } from "./types";
import { buildView, stats } from "./view";

const src = (s: ReturnType<typeof snapshotOf>) => Array.from(buildView(s).srcIndex);
const kmAt = (s: ReturnType<typeof snapshotOf>, i: number) => buildView(s).full.cumKm[i]!;

describe("buildView", () => {
  it("shows the whole recording at first, measured from its start", () => {
    const view = buildView(snapshotOf());
    expect(view.lat).toHaveLength(11);
    expect(view.cumKm[10]).toBeCloseTo(1.11, 1);
    expect(view.trimInFull).toEqual({ start: 0, end: 10 });
  });

  it("is memoised, and keeps the full track while only the trim changes", () => {
    const s = snapshotOf();
    expect(buildView(s)).toBe(buildView(s));
    expect(buildView(setTrim(s, { startKm: 0.2 })).full).toBe(buildView(s).full);
  });

  it("trims the start the rider sees when reversed", () => {
    const back = reverse(snapshotOf());
    expect(src(back)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    const s = setTrim(back, { startKm: kmAt(back, 2) });
    expect(s.edits.trim).toEqual({ start: 0, end: 8 });
    expect(src(s)).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(buildView(s).trimInFull).toEqual({ start: 2, end: 10 });
  });

  it("applies removals before the trim and measures across the gap", () => {
    const s = snapshotOf();
    const cut = setTrim(removeRange(s, 4, 6), { startKm: kmAt(s, 1), endKm: kmAt(s, 9) });
    expect(src(cut)).toEqual([1, 2, 3, 7, 8, 9]);
    expect(buildView(cut).full.srcIndex).toHaveLength(8);
    expect(buildView(cut).trimInFull).toEqual({ start: 1, end: 6 });
    expect(buildView(cut).cumKm[5]).toBeCloseTo(kmAt(s, 9) - kmAt(s, 1), 6);
  });

  it("reduces points but never leaves a gap an upload would refuse", () => {
    const straight = snapshotOf(line(1000));
    const view = buildView(setSimplify(straight, 10));
    expect(view.lat.length).toBeLessThan(200);
    expect(view.srcIndex[0]).toBe(0);
    expect(view.srcIndex.at(-1)).toBe(999);
    expect(readiness({ lat: view.lat, lon: view.lon, bytes: 1 })).toEqual([]);
    expect(view.full.lat).toHaveLength(1000);
  });

  it("keeps the point where an extension meets the recording when reducing", () => {
    const s = setSimplify(extend(snapshotOf(), "start", { lat: 11.59, lon: 76.1 }), 10);
    const view = buildView(s);
    expect(view.srcIndex).toContain(0);
    expect(view.srcIndex[0]).toBe(-1);
  });

  it("handles 100,000 points quickly", () => {
    const n = 100_000;
    const source: SourceTrack = {
      lat: Float64Array.from({ length: n }, (_, i) => 11 + i * 0.00002),
      lon: Float64Array.from({ length: n }, (_, i) => 76 + Math.sin(i / 30) * 0.001),
      ele: new Float32Array(n),
      time: new Float64Array(n).fill(NaN),
      segmentStarts: [0],
      name: "Big",
      fileCount: 1,
    };
    const s = initialSnapshot(source, []);
    const started = performance.now();
    buildView(s);
    // The target is about 50 ms; the limit leaves room for a slow shared CI machine.
    expect(performance.now() - started).toBeLessThan(600);
    expect(buildView(setSimplify(s, 5)).lat.length).toBeLessThan(n / 2);
  });
});

describe("stats", () => {
  it("gives distance, climb, range and counts", () => {
    const s = snapshotOf(line(100, undefined, { ele: (i) => 100 + i }), '<wpt lat="11.6" lon="76.1"><name>Gate</name></wpt>');
    const r = stats(buildView(s));
    expect(r).toMatchObject({ points: 100, places: 1, lossM: 0, minM: 100, maxM: 199 });
    expect(r.gainM).toBeGreaterThan(90);
    expect(r.distanceKm).toBeCloseTo(11, 0);
  });

  it("gives no elevation when too few points have one", () => {
    const r = stats(buildView(snapshotOf(line(10, undefined, { ele: (i) => (i < 5 ? 100 : undefined) }))));
    expect(r).toMatchObject({ gainM: null, lossM: null, minM: null, maxM: null });
  });
});
