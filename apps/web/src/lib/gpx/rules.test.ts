// @vitest-environment node
import { describe, expect, it } from "vitest";
import { analyzeTrack } from "../../server/gpx/analyze";
import { line, type P } from "./fixtures";
import { EDITOR_IMPORT_MAX_BYTES, gainLoss, GPX_MAX_BYTES, readiness } from "./rules";

const run = (points: P[], bytes = 1000) =>
  readiness({ lat: points.map((p) => p.lat), lon: points.map((p) => p.lon), time: points.map((p) => p.time ?? NaN), bytes });
const codes = (points: P[], bytes?: number) => run(points, bytes).map((i) => i.code);
const t0 = Date.parse("2026-01-01T00:00:00Z");

describe("readiness", () => {
  const cases: [string, P[], string[]][] = [
    ["a good track", line(100), []],
    ["10 points over 11 km", line(10, undefined, { step: 0.01 }), []],
    ["no points", [], ["too_few_points"]],
    ["4 points over 333 m", line(4), ["too_few_points"]],
    ["repeated points counted once", line(4).flatMap((p) => Array<P>(20).fill(p)), ["too_few_points"]],
    ["60 points that barely move", line(60, undefined, { step: 0.0000001 }), ["too_short"]],
    ["630 km", line(600, { lat: 8, lon: 77 }, { step: 0.0095 }), ["too_long"]],
    ["over 100,000 points", line(100_001, { lat: 8, lon: 77 }, { step: 0.00001 }), ["too_many_points"]],
    ["impossible speeds", line(100, undefined, { time: (i) => t0 + i * 1000 }), ["jump"]],
    ["positions off the Earth", line(100, { lat: 95, lon: 10 }), ["invalid_coordinates", "too_few_points"]],
  ];
  it.each(cases)("agrees with the server on %s", (_label, points, expected) => {
    expect(codes(points)).toEqual(expected);
    expect(analyzeTrack([points]).ok).toBe(expected.length === 0);
  });

  it("points at the far side of each jump", () => {
    const points = [...line(50), ...line(50, { lat: 11.8, lon: 76.1 })];
    expect(run(points)).toEqual([{ code: "jump", message: expect.stringContaining("5 km"), indices: [50] }]);
    expect(analyzeTrack([points]).ok).toBe(false);
  });

  it("refuses a file over the upload limit, which is below the editor's import limit", () => {
    expect(codes(line(100), GPX_MAX_BYTES)).toEqual([]);
    expect(codes(line(100), GPX_MAX_BYTES + 1)).toEqual(["too_large"]);
    expect(EDITOR_IMPORT_MAX_BYTES).toBeGreaterThan(GPX_MAX_BYTES);
  });
});

describe("gainLoss", () => {
  it("counts a climb and ignores jitter", () => {
    expect(gainLoss(Float32Array.from({ length: 100 }, (_, i) => 100 + i)).gainM).toBeGreaterThan(90);
    expect(gainLoss(Array.from({ length: 100 }, (_, i) => 500 + (i % 2)))).toEqual({ gainM: 0, lossM: 0 });
    expect(gainLoss([])).toEqual({ gainM: 0, lossM: 0 });
  });
});
