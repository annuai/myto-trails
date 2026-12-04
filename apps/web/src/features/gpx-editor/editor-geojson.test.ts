import { describe, expect, it } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import { keptLine, trimmedLines, viewBounds } from "./editor-geojson";
import { setTrim } from "./model/edits";
import { snapshotOf } from "./model/fixtures";
import { buildView } from "./model/view";

const snapshot = snapshotOf(line(11));
const whole = buildView(snapshot);
const trimmed = buildView(setTrim(snapshot, { startKm: whole.cumKm[2]!, endKm: whole.cumKm[7]! }));

describe("editor map shapes", () => {
  it("draws the kept route as [lon, lat]", () => {
    const { coordinates } = keptLine(trimmed).geometry;
    expect(coordinates).toHaveLength(6);
    expect(coordinates[0]).toEqual([trimmed.lon[0], trimmed.lat[0]]);
  });

  it("draws the trimmed parts so that they touch the kept route", () => {
    const [head, tail] = trimmedLines(trimmed).geometry.coordinates;
    const kept = keptLine(trimmed).geometry.coordinates;
    expect(head).toHaveLength(3);
    expect(head!.at(-1)).toEqual(kept[0]);
    expect(tail).toHaveLength(4);
    expect(tail![0]).toEqual(kept.at(-1));
  });

  it("draws nothing for an untrimmed route", () => {
    expect(trimmedLines(whole).geometry.coordinates).toEqual([]);
  });

  it("bounds include the trimmed parts", () => {
    expect(viewBounds(trimmed)).toEqual([[76.1, whole.lat[0]], [76.1, whole.lat[10]]]);
  });

  it("has no bounds and no line without points", () => {
    const empty = { lat: new Float64Array(), lon: new Float64Array() };
    expect(viewBounds({ ...empty, full: { ...whole.full, ...empty } })).toBeNull();
    expect(keptLine({ lat: whole.lat.subarray(0, 1), lon: whole.lon.subarray(0, 1) }).geometry.coordinates).toEqual([]);
  });
});
