// @vitest-environment node
import { describe, expect, it } from "vitest";
import { appendSource, fromParsed } from "./source";

const pt = (lat: number, ele?: number) => ({ lat, lon: 76.1, ele });
const parsed = fromParsed({
  ok: true,
  tracks: [[pt(11, 100), pt(11, 100), pt(11.001, 99999)], [pt(11.001), pt(11.002)]],
  waypoints: [{ lat: 11, lon: 76.1, name: "Gate", desc: "Shut at 6" }, { lat: 11.002, lon: 76.1, name: "Top" }],
  name: " Ridge ",
});

describe("fromParsed", () => {
  it("joins segments, drops repeats and impossible elevations, and keeps places", () => {
    const { source, places } = parsed;
    expect(Array.from(source.lat)).toEqual([11, 11.001, 11.002]);
    expect(Array.from(source.ele)).toEqual([100, NaN, NaN]);
    expect(source.time.every(Number.isNaN)).toBe(true);
    expect(source).toMatchObject({ segmentStarts: [0, 2], name: "Ridge", fileCount: 1 });
    expect(places).toMatchObject([{ name: "Gate", note: "Shut at 6" }, { name: "Top" }]);
    expect(places[0]!.id).not.toBe(places[1]!.id);
    expect(places[1]).not.toHaveProperty("note");
  });
});

describe("appendSource", () => {
  it("adds the second file after the first, without repeating the joining point", () => {
    const b = fromParsed({ ok: true, tracks: [[pt(11.002), pt(11.003)]], waypoints: [], name: "Other" }).source;
    const joined = appendSource(parsed.source, b);
    expect(Array.from(joined.lat)).toEqual([11, 11.001, 11.002, 11.003]);
    expect(joined).toMatchObject({ segmentStarts: [0, 2, 3], name: "Ridge", fileCount: 2 });
    expect(joined.ele).toHaveLength(4);
  });
});
