// Every change the rider can make: (snapshot, ...) => new snapshot. A change that cannot be made (it would leave fewer than two
// recorded points, or points at nothing) returns the same snapshot, which history ignores.

import { haversineKm } from "@moto-trails/domain";
import type { LatLon } from "@/lib/gpx/rules";
import { indexAtKm, nearestIndex } from "./detect";
import { appendSource, newPlaceId } from "./source";
import type { Edits, Place, Pt, Range, Side, Snapshot, SourceTrack } from "./types";
import { buildView, fullTrack, keptIndices, trimInFull } from "./view";

const EXTEND_STEP_KM = 0.025;
const SNAP_M = 50;
const NAME_MAX = 120;
const NOTE_MAX = 500;

/** The state right after import: everything kept. */
export function initialSnapshot(source: SourceTrack, places: Place[]): Snapshot {
  return {
    source,
    edits: { name: source.name.slice(0, NAME_MAX), trim: { start: 0, end: Math.max(0, source.lat.length - 1) }, removed: [], extendStart: [], extendEnd: [], reversed: false, simplifyM: null, places },
  };
}

const change = (s: Snapshot, edits: Partial<Edits>): Snapshot => ({ source: s.source, edits: { ...s.edits, ...edits } });

/** The recorded (source order) side behind a side the rider sees. */
const sourceSide = (s: Snapshot, side: Side): Side => (s.edits.reversed ? (side === "start" ? "end" : "start") : side);
const extensionKey = (side: Side) => (side === "start" ? "extendStart" : "extendEnd");

/** Whether at least two recorded points would remain. */
function enough(source: SourceTrack, trim: Edits["trim"], removed: Range[]): boolean {
  let n = 0;
  for (const i of keptIndices(source.lat.length, removed)) if (i >= trim.start && i <= trim.end && ++n === 2) return true;
  return false;
}

/** Moves the ends to positions in the full track. Moving a side drops its straight-line extension. */
function trimTo(s: Snapshot, to: { start?: number; end?: number }): Snapshot {
  const { srcIndex } = fullTrack(s);
  const trim = { ...s.edits.trim };
  const extensions: Partial<Edits> = {};
  let changed = false;
  for (const side of ["start", "end"] as const) {
    const k = to[side];
    if (k === undefined) continue;
    const raw = sourceSide(s, side);
    const key = extensionKey(raw);
    if (s.edits[key].length) {
      extensions[key] = [];
      changed = true;
    }
    if (trim[raw] !== srcIndex[k]) {
      trim[raw] = srcIndex[k]!;
      changed = true;
    }
  }
  return changed && enough(s.source, trim, s.edits.removed) ? change(s, { ...extensions, trim }) : s;
}

/**
 * Sets either end by distance along the full track. The start is held before the end. A side given where it already is counts as
 * untouched (and keeps its extension), so a two-handle control can always pass both.
 */
export function setTrim(s: Snapshot, to: { startKm?: number; endKm?: number }): Snapshot {
  const { cumKm } = fullTrack(s);
  const last = cumKm.length - 1;
  if (last < 1) return s;
  const now = trimInFull(s);
  let start = to.startKm === undefined ? undefined : indexAtKm(cumKm, to.startKm);
  let end = to.endKm === undefined ? undefined : indexAtKm(cumKm, to.endKm);
  if (start !== undefined) start = Math.max(0, Math.min(start, (end === undefined ? now.end : Math.max(end, 1)) - 1));
  if (end !== undefined) end = Math.min(last, Math.max(end, (start ?? now.start) + 1));
  return trimTo(s, { start: start === now.start ? undefined : start, end: end === now.end ? undefined : end });
}

/** Cuts a length off the current ends (for privacy), never less than asked. An extension on that side goes too. */
export function hideEnds(s: Snapshot, hide: { startKm?: number; endKm?: number }): Snapshot {
  const { cumKm } = fullTrack(s);
  const now = trimInFull(s);
  let start: number | undefined;
  let end: number | undefined;
  if (hide.startKm !== undefined) {
    const target = cumKm[now.start]! + hide.startKm - 1e-9;
    start = now.start;
    while (start < cumKm.length && cumKm[start]! < target) start++;
  }
  if (hide.endKm !== undefined) {
    const target = cumKm[now.end]! - hide.endKm + 1e-9;
    end = now.end;
    while (end >= 0 && cumKm[end]! > target) end--;
  }
  // Too short to hide that much: change nothing rather than hide less than promised.
  if ((start ?? now.start) >= (end ?? now.end)) return s;
  return trimTo(s, { start, end });
}

/** Which extension (source side) an added view point belongs to, and where in it. */
function addedAt(s: Snapshot, viewIndex: number): { side: Side; k: number } | null {
  const view = buildView(s);
  // Told apart by order first: two extensions that meet (closing a loop) can hold the same position.
  const side = sourceSide(s, viewIndex < view.srcIndex.findIndex((i) => i >= 0) ? "start" : "end");
  const k = s.edits[extensionKey(side)].findIndex((p) => p.lat === view.lat[viewIndex] && p.lon === view.lon[viewIndex]);
  return k >= 0 ? { side, k } : null;
}

function setSideAt(s: Snapshot, side: Side, viewIndex: number): Snapshot {
  const src = buildView(s).srcIndex[viewIndex];
  if (src === undefined) return s;
  const raw = sourceSide(s, side);
  if (src === -1) {
    // A point on this side's own extension shortens it; one on the far side would discard the whole recording.
    const hit = addedAt(s, viewIndex);
    if (!hit || hit.side !== raw) return s;
    const key = extensionKey(raw);
    const next = raw === "start" ? s.edits[key].slice(hit.k) : s.edits[key].slice(0, hit.k + 1);
    return next.length === s.edits[key].length ? s : change(s, { [key]: next });
  }
  return trimTo(s, { [side]: fullTrack(s).srcIndex.indexOf(src) });
}

/** Starts the route at a point of the view. */
export const setStartAt = (s: Snapshot, viewIndex: number): Snapshot => setSideAt(s, "start", viewIndex);
/** Ends the route at a point of the view. */
export const setEndAt = (s: Snapshot, viewIndex: number): Snapshot => setSideAt(s, "end", viewIndex);

function merge(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && r.from <= last.to + 1) last.to = Math.max(last.to, r.to);
    else out.push({ ...r });
  }
  return out;
}

function remove(s: Snapshot, ranges: Range[], added: { start: Set<number>; end: Set<number> }): Snapshot {
  if (!ranges.length && !added.start.size && !added.end.size) return s;
  const removed = ranges.length ? merge([...s.edits.removed, ...ranges]) : s.edits.removed;
  if (!enough(s.source, s.edits.trim, removed)) return s;
  return change(s, {
    removed,
    extendStart: added.start.size ? s.edits.extendStart.filter((_, i) => !added.start.has(i)) : s.edits.extendStart,
    extendEnd: added.end.size ? s.edits.extendEnd.filter((_, i) => !added.end.has(i)) : s.edits.extendEnd,
  });
}

/** Cuts the section between two view points, both included, with everything recorded between them. */
export function removeRange(s: Snapshot, fromViewIdx: number, toViewIdx: number): Snapshot {
  const view = buildView(s);
  const a = Math.max(0, Math.min(fromViewIdx, toViewIdx));
  const b = Math.min(view.lat.length - 1, Math.max(fromViewIdx, toViewIdx));
  let from = Infinity;
  let to = -Infinity;
  const added = { start: new Set<number>(), end: new Set<number>() };
  const span: Record<Side, number[]> = { start: [], end: [] };
  for (let i = a; i <= b; i++) {
    const src = view.srcIndex[i]!;
    if (src >= 0) {
      from = Math.min(from, src);
      to = Math.max(to, src);
    } else {
      const hit = addedAt(s, i);
      if (hit) span[hit.side].push(hit.k);
    }
  }
  // Point reduction hides extension points, so everything between the matched ones goes too.
  for (const side of ["start", "end"] as const) {
    if (span[side].length) for (let k = Math.min(...span[side]); k <= Math.max(...span[side]); k++) added[side].add(k);
  }
  return remove(s, from <= to ? [{ from, to }] : [], added);
}

/** Removes single view points (GPS spikes), leaving what lies between them. */
export function removePoints(s: Snapshot, viewIndices: number[]): Snapshot {
  const view = buildView(s);
  const ranges: Range[] = [];
  const added = { start: new Set<number>(), end: new Set<number>() };
  for (const i of viewIndices) {
    const src = view.srcIndex[i];
    if (src === undefined) continue;
    if (src >= 0) ranges.push({ from: src, to: src });
    else {
      const hit = addedAt(s, i);
      if (hit) added[hit.side].add(hit.k);
    }
  }
  return remove(s, ranges, added);
}

/** Rides the route the other way. */
export const reverse = (s: Snapshot): Snapshot => change(s, { reversed: !s.edits.reversed });

/** Draws a straight line from an end the rider sees to a new position, with a point every 25 m at the end's elevation. */
export function extend(s: Snapshot, side: Side, to: LatLon): Snapshot {
  const view = buildView(s);
  const at = side === "start" ? 0 : view.lat.length - 1;
  if (at < 0 || !(Math.abs(to.lat) <= 90 && Math.abs(to.lon) <= 180)) return s;
  const lat = view.lat[at]!;
  const lon = view.lon[at]!;
  const km = haversineKm({ lat, lon }, to);
  if (km === 0) return s;
  const ele = view.ele[at]!;
  const steps = Math.ceil(km / EXTEND_STEP_KM);
  // From the old end outwards, ending exactly on the chosen position.
  const line: Pt[] = Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    const p = t === 1 ? { lat: to.lat, lon: to.lon } : { lat: lat + (to.lat - lat) * t, lon: lon + (to.lon - lon) * t };
    return Number.isNaN(ele) ? p : { ...p, ele };
  });
  return sourceSide(s, side) === "start"
    ? change(s, { extendStart: [...line.reverse(), ...s.edits.extendStart] })
    : change(s, { extendEnd: [...s.edits.extendEnd, ...line] });
}

/** Sets the point-reduction tolerance in metres; null (or 0) keeps every point. */
export function setSimplify(s: Snapshot, toleranceM: number | null): Snapshot {
  const simplifyM = toleranceM !== null && toleranceM > 0 ? toleranceM : null;
  return simplifyM === s.edits.simplifyM ? s : change(s, { simplifyM });
}

/** Renames the route (at most 120 characters). */
export function rename(s: Snapshot, name: string): Snapshot {
  const next = name.slice(0, NAME_MAX);
  return next === s.edits.name ? s : change(s, { name: next });
}

function reversedTrack(t: SourceTrack): SourceTrack {
  const n = t.lat.length;
  return {
    ...t,
    lat: t.lat.slice().reverse(),
    lon: t.lon.slice().reverse(),
    ele: t.ele.slice().reverse(),
    time: t.time.slice().reverse(),
    segmentStarts: t.segmentStarts.map((_, i) => n - (t.segmentStarts[t.segmentStarts.length - i] ?? n)),
  };
}

/**
 * Adds another recording, and its places, after the end the rider sees. Points trimmed from that end stay hidden (as a removed
 * section), so a privacy trim is not undone, and its straight-line extension is dropped because it no longer leads anywhere.
 */
export function appendTrack(s: Snapshot, other: { source: SourceTrack; places: Place[] }): Snapshot {
  const { source, edits } = s;
  const places = [...edits.places, ...other.places];
  const length = source.lat.length;
  if (!other.source.lat.length) return s;
  if (!edits.reversed) {
    const merged = appendSource(source, other.source);
    const removed = edits.trim.end < length - 1 ? merge([...edits.removed, { from: edits.trim.end + 1, to: length - 1 }]) : edits.removed;
    return { source: merged, edits: { ...edits, places, removed, extendEnd: [], trim: { start: edits.trim.start, end: merged.lat.length - 1 } } };
  }
  // Reversed, the visible end is the recorded start, so the other file goes in front, back to front.
  const joined = appendSource(reversedTrack(other.source), source);
  const merged = { ...joined, name: source.name };
  const shift = merged.lat.length - length;
  const moved = edits.removed.map((r) => ({ from: r.from + shift, to: r.to + shift }));
  const removed = edits.trim.start > 0 ? merge([...moved, { from: shift, to: shift + edits.trim.start - 1 }]) : moved;
  return { source: merged, edits: { ...edits, places, removed, extendStart: [], trim: { start: 0, end: edits.trim.end + shift } } };
}

/** The position moved onto the track when it is within 50 m of a point. */
function snapped(s: Snapshot, at: LatLon): LatLon {
  const view = buildView(s);
  const { index, distanceM } = nearestIndex(view, at);
  return distanceM <= SNAP_M ? { lat: view.lat[index]!, lon: view.lon[index]! } : { lat: at.lat, lon: at.lon };
}

const placed = (id: string, at: LatLon, name: string, note: string | undefined): Place => {
  const text = note?.trim().slice(0, NOTE_MAX);
  return { id, lat: at.lat, lon: at.lon, name: name.slice(0, NAME_MAX), ...(text ? { note: text } : {}) };
};

/** Adds a place, moved onto the track when within 50 m unless `snap` is false. */
export function addPlace(s: Snapshot, p: LatLon & { name: string; note?: string; snap?: boolean }): Snapshot {
  const at = p.snap === false ? p : snapped(s, p);
  return change(s, { places: [...s.edits.places, placed(newPlaceId(), at, p.name, p.note)] });
}

/** Changes a place's name, note or position (as given, without snapping). An empty note removes it. */
export function updatePlace(s: Snapshot, id: string, patch: Partial<Omit<Place, "id">>): Snapshot {
  const old = s.edits.places.find((p) => p.id === id);
  if (!old) return s;
  const next = { ...old, ...patch };
  const place = placed(id, next, next.name, next.note);
  if (place.name === old.name && place.note === old.note && place.lat === old.lat && place.lon === old.lon) return s;
  return change(s, { places: s.edits.places.map((p) => (p.id === id ? place : p)) });
}

/** Moves a place (a marker drag), snapping like `addPlace`. */
export const movePlace = (s: Snapshot, id: string, to: LatLon, snap = true): Snapshot => {
  const at = snap ? snapped(s, to) : to;
  return updatePlace(s, id, { lat: at.lat, lon: at.lon });
};

/** Removes a place. */
export function deletePlace(s: Snapshot, id: string): Snapshot {
  const places = s.edits.places.filter((p) => p.id !== id);
  return places.length === s.edits.places.length ? s : change(s, { places });
}
