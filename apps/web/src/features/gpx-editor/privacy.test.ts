import { describe, expect, it } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import { addPlace, hideEnds, reverse, setSimplify } from "./model/edits";
import { snapshotOf } from "./model/fixtures";
import { exposedPlaces, shownEnds } from "./privacy";

// 60 points about 111 m apart, going north.
const route = () => snapshotOf(line(60));
const at = (i: number) => ({ lat: line(60)[i]!.lat, lon: line(60)[i]!.lon });
const beside = (i: number) => ({ lat: at(i).lat, lon: at(i).lon + 0.001 }); // about 110 m east of the line
const hidden = { startKm: 0.5, endKm: 0.5 };
const names = (s: ReturnType<typeof route>) => exposedPlaces(s).map((p) => p.name);

describe("shownEnds", () => {
  it("says which recorded ends are still visible, as the rider sees them", () => {
    expect(shownEnds(route())).toEqual({ start: true, end: true });
    const s = hideEnds(route(), { startKm: 0.5 });
    expect(shownEnds(s)).toEqual({ start: false, end: true });
    expect(shownEnds(reverse(s))).toEqual({ start: true, end: false });
  });
});

describe("exposedPlaces", () => {
  it("finds a home beside a trimmed end", () => {
    const s = addPlace(route(), { ...at(0), name: "Home", snap: false });
    expect(names(s)).toEqual([]);
    expect(names(hideEnds(s, hidden))).toEqual(["Home"]);
    expect(names(reverse(hideEnds(s, hidden)))).toEqual(["Home"]);
  });
  it("finds a place off the line near an original end, trimmed or not", () => {
    expect(names(addPlace(route(), { ...beside(59), name: "Gate", snap: false }))).toEqual(["Gate"]);
  });
  it("leaves alone places on the visible route and places far from the ends", () => {
    let s = addPlace(route(), { ...at(6), name: "Tea stall", snap: false });
    s = addPlace(s, { ...beside(30), name: "Viewpoint", snap: false });
    expect(names(hideEnds(s, hidden))).toEqual([]);
  });
  it("measures to the line, not only to the points a reduced track keeps", () => {
    const s = addPlace(hideEnds(route(), hidden), { ...at(8), name: "Halfway between kept points", snap: false });
    expect(names(setSimplify(s, 10))).toEqual([]);
  });
});
