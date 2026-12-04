// @vitest-environment node
import { describe, expect, it } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import {
  addPlace, appendTrack, deletePlace, extend, hideEnds, movePlace, removePoints, removeRange, rename, reverse, setEndAt, setSimplify,
  setStartAt, setTrim, updatePlace,
} from "./edits";
import { snapshotOf } from "./fixtures";
import type { Snapshot } from "./types";
import { buildView } from "./view";

const src = (s: Snapshot) => Array.from(buildView(s).srcIndex);
const lats = (s: Snapshot) => Array.from(buildView(s).lat, (v) => Number(v.toFixed(4)));
/** Neighbouring points of the test line are about 111 m apart. */
const km = (s: Snapshot, i: number) => buildView(s).full.cumKm[i]!;

describe("setTrim", () => {
  const s = snapshotOf();

  it("keeps the start before the end", () => {
    expect(src(setTrim(s, { startKm: 99 }))).toEqual([9, 10]);
    expect(src(setTrim(s, { endKm: -1 }))).toEqual([0, 1]);
    expect(src(setTrim(s, { startKm: km(s, 6), endKm: km(s, 2) }))).toEqual([1, 2]);
  });

  it("can widen the trim again", () => {
    expect(src(setTrim(setTrim(s, { startKm: km(s, 5) }), { startKm: 0 }))).toHaveLength(11);
  });

  it("clears the extension of the side it moves and no other", () => {
    const both = extend(extend(s, "start", { lat: 11.599, lon: 76.1 }), "end", { lat: 11.611, lon: 76.1 });
    const moved = setTrim(both, { startKm: km(s, 2), endKm: km(s, 10) });
    expect(moved.edits.extendStart).toEqual([]);
    expect(moved.edits.extendEnd).toBe(both.edits.extendEnd);
    expect(setTrim(both, { startKm: 0 })).toBe(both);
  });

  it("does nothing, and returns the same snapshot, when nothing moves", () => {
    expect(setTrim(s, { startKm: 0, endKm: 99 })).toBe(s);
  });
});

describe("setStartAt and setEndAt", () => {
  it("cut at a point of the view", () => {
    const s = snapshotOf();
    expect(src(setEndAt(setStartAt(s, 2), 5))).toEqual([2, 3, 4, 5, 6, 7]);
    expect(src(setStartAt(reverse(s), 2))).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(setStartAt(s, 10)).toBe(s);
  });

  it("shorten an extension, and refuse a point on the far one", () => {
    const s = extend(snapshotOf(), "start", { lat: 11.599, lon: 76.1 });
    const added = s.edits.extendStart.length;
    const shorter = setStartAt(s, 2);
    expect(shorter.edits.extendStart).toHaveLength(added - 2);
    expect(buildView(shorter).lat[0]).toBe(buildView(s).lat[2]);
    expect(setEndAt(s, 2)).toBe(s);
    expect(setStartAt(s, added + 3).edits).toMatchObject({ extendStart: [], trim: { start: 3, end: 10 } });
  });
});

describe("hideEnds", () => {
  it("cuts at least the length asked from the current ends", () => {
    const s = setStartAt(snapshotOf(line(21)), 2);
    const hidden = hideEnds(s, { startKm: 0.5, endKm: 0.5 });
    expect(src(hidden)[0]).toBe(7);
    expect(src(hidden).at(-1)).toBe(15);
  });

  it("works on the ends the rider sees, and drops that side's extension", () => {
    const s = extend(reverse(snapshotOf()), "start", { lat: 11.62, lon: 76.1 });
    const hidden = hideEnds(s, { startKm: 0.5 });
    expect(hidden.edits.extendStart.length + hidden.edits.extendEnd.length).toBe(0);
    expect(src(hidden)[0]).toBe(5);
  });

  it("changes nothing when the track is too short to hide that much", () => {
    const s = snapshotOf();
    expect(hideEnds(s, { startKm: 2 })).toBe(s);
    expect(hideEnds(s, { startKm: 1, endKm: 1 })).toBe(s);
  });
});

describe("removing", () => {
  it("removes a section in either direction and merges ranges", () => {
    const s = removeRange(removeRange(snapshotOf(), 5, 3), 3, 4);
    expect(s.edits.removed).toEqual([{ from: 3, to: 7 }]);
    expect(src(s)).toEqual([0, 1, 2, 8, 9, 10]);
  });

  it("removes single points only, when reversed too", () => {
    const s = removePoints(reverse(snapshotOf()), [1, 3]);
    expect(src(s)).toEqual([10, 8, 6, 5, 4, 3, 2, 1, 0]);
  });

  it("removes recorded and added points together", () => {
    const s = extend(snapshotOf(), "end", { lat: 11.611, lon: 76.1 });
    const cut = removeRange(s, 9, 12);
    expect(src(cut).slice(0, 10)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, -1]);
    expect(cut.edits.extendEnd).toHaveLength(s.edits.extendEnd.length - 2);
  });

  it("refuses to leave fewer than two recorded points", () => {
    const s = snapshotOf();
    expect(removeRange(s, 0, 9)).toBe(s);
    expect(removePoints(s, [])).toBe(s);
  });
});

describe("extend", () => {
  it("draws a point every 25 m at the end's elevation, from the end the rider sees", () => {
    const s = snapshotOf(line(11, undefined, { ele: (i) => 100 + i }));
    const out = extend(s, "end", { lat: 11.611, lon: 76.1 });
    const view = buildView(out);
    expect(view.lat.length).toBe(11 + 5);
    expect(view.lat.at(-1)).toBe(11.611);
    expect(view.ele.at(-1)).toBe(110);
    for (let i = 11; i < view.lat.length; i++) expect(view.cumKm[i]! - view.cumKm[i - 1]!).toBeLessThanOrEqual(0.025);

    const reversed = extend(reverse(s), "start", { lat: 11.611, lon: 76.1 });
    expect(reversed.edits.extendEnd).toHaveLength(5);
    expect(buildView(reversed).lat[0]).toBe(11.611);
  });

  it("grows an extension further from its tip", () => {
    const s = extend(extend(snapshotOf(), "start", { lat: 11.599, lon: 76.1 }), "start", { lat: 11.598, lon: 76.1 });
    expect(lats(s)[0]).toBe(11.598);
    expect([...lats(s)].sort()).toEqual(lats(s));
  });
});

describe("appendTrack", () => {
  const other = () => snapshotOf(line(3, { lat: 11.62, lon: 76.1 }), '<wpt lat="11.62" lon="76.1"><name>Camp</name></wpt>');
  const add = (s: Snapshot) => appendTrack(s, { source: other().source, places: other().edits.places });

  it("adds after the end without bringing trimmed points back", () => {
    const s = add(setEndAt(snapshotOf(), 8));
    expect(src(s)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13]);
    expect(s.edits.places.map((p) => p.name)).toEqual(["Camp"]);
    expect(s.source.fileCount).toBe(2);
  });

  it("adds after the visible end of a reversed route", () => {
    const before = setEndAt(setStartAt(reverse(snapshotOf()), 1), 7);
    const s = add(before);
    expect(lats(s)).toEqual([...lats(before), 11.62, 11.621, 11.622]);
    expect(s.source.name).toBe(before.source.name);
  });
});

describe("places and settings", () => {
  const s = snapshotOf();

  it("snaps a new place within 50 m, unless told not to", () => {
    const near = { lat: 11.6021, lon: 76.1002, name: "Tea" };
    expect(addPlace(s, near).edits.places[0]).toMatchObject({ lat: 11.602, lon: 76.1 });
    expect(addPlace(s, { ...near, snap: false }).edits.places[0]).toMatchObject({ lat: 11.6021, lon: 76.1002 });
    expect(addPlace(s, { ...near, lon: 76.11 }).edits.places[0]).toMatchObject({ lon: 76.11 });
  });

  it("updates, moves and deletes a place", () => {
    const one = addPlace(s, { lat: 11.6, lon: 76.1, name: "A", note: " n " });
    const { id } = one.edits.places[0]!;
    expect(one.edits.places[0]!.note).toBe("n");
    const renamed = updatePlace(one, id, { name: "B".repeat(200), note: "" });
    expect(renamed.edits.places[0]!.name).toHaveLength(120);
    expect(renamed.edits.places[0]).not.toHaveProperty("note");
    expect(movePlace(renamed, id, { lat: 11.6051, lon: 76.1 }).edits.places[0]!.lat).toBeCloseTo(11.605, 9);
    expect(deletePlace(renamed, id).edits.places).toEqual([]);
    expect(deletePlace(one, "nope")).toBe(one);
    expect(updatePlace(one, id, {})).toBe(one);
  });

  it("renames and sets point reduction without touching the original", () => {
    expect(rename(s, "New").edits.name).toBe("New");
    expect(s.edits.name).toBe("Test track");
    expect(setSimplify(s, 0)).toBe(s);
    expect(setSimplify(s, 5).edits.simplifyM).toBe(5);
  });
});
