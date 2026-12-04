// @vitest-environment node
import { describe, expect, it } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import { parseGpx } from "@/lib/gpx/parse";
import { rename, reverse } from "./edits";
import { estimateBytes, fileName, handoffGpx, toGpx } from "./export";
import { snapshotOf } from "./fixtures";
import { fromParsed } from "./source";

const t0 = Date.parse("2026-01-01T00:00:00Z");
const s = rename(
  snapshotOf(line(20, undefined, { ele: (i) => (i === 3 ? undefined : 100.5 + i), time: (i) => t0 + i * 10_000 }), '<wpt lat="11.6" lon="76.1"><name>Tea &amp; rest</name><desc>Open &lt;daily&gt;</desc></wpt>'),
  "Hills & <valleys>",
);
const read = (xml: string) => {
  const r = parseGpx(xml);
  if (!r.ok) throw new Error(r.error);
  return { ...fromParsed(r) };
};

describe("toGpx", () => {
  it("round trips the line, elevation, times, name and places", () => {
    const { source, places } = read(toGpx(s, { keepTime: true, includePlaces: true }));
    expect(source.name).toBe("Hills & <valleys>");
    expect(source.lat).toEqual(s.source.lat.map((v) => Number(v.toFixed(5))));
    expect(source.ele).toEqual(s.source.ele);
    expect(source.time).toEqual(s.source.time);
    expect(places).toMatchObject([{ name: "Tea & rest", note: "Open <daily>" }]);
  });

  it("can leave out times and places", () => {
    const xml = toGpx(s, { keepTime: false, includePlaces: false });
    expect(xml).not.toMatch(/<time>|<wpt/);
  });

  it("never writes times for the upload, nor backwards times for a reversed ride", () => {
    expect(handoffGpx(s)).not.toContain("<time>");
    expect(handoffGpx(s)).toContain("<wpt");
    expect(toGpx(reverse(s), { keepTime: true, includePlaces: true })).not.toContain("<time>");
  });

  it("names an unnamed route", () => {
    expect(toGpx(rename(s, "  "), { keepTime: false, includePlaces: false })).toContain("<name>Track</name>");
  });
});

describe("estimateBytes", () => {
  const options = { keepTime: true, includePlaces: true };
  const size = (x: typeof s) => new TextEncoder().encode(toGpx(x, options)).length;

  it("is exact for a short track and within 2% for a long one", () => {
    expect(estimateBytes(s, options)).toBe(size(s));
    const long = snapshotOf(line(9000, undefined, { step: 0.0000137, ele: (i) => i % 900, time: (i) => t0 + i * 1000 }));
    expect(Math.abs(estimateBytes(long, options) / size(long) - 1)).toBeLessThan(0.02);
  });
});

describe("fileName", () => {
  it("is safe and never empty", () => {
    expect(fileName("  Ooty / Coonoor: day 1. ")).toBe("Ooty-Coonoor-day-1.gpx");
    expect(fileName("../..")).toBe("track.gpx");
    expect(fileName("ಬೆಟ್ಟ")).toBe("ಬೆಟ್ಟ.gpx");
  });
});
