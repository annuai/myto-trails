// Applies the edits to the source: removals, trim, extensions, point reduction, then direction.

import { haversineKm } from "@moto-trails/domain";
import { gainLoss, simplifyMask } from "@/lib/gpx/rules";
import type { FullTrack, Pt, Range, Snapshot, SourceTrack, Stats, View } from "./types";

/** Point reduction can be quadratic, so a long track is reduced in blocks of this many points. */
const SIMPLIFY_BLOCK = 4000;
/** Reduction keeps points at least this close: a straight road thinned to its two ends would be refused as a 5 km jump. */
const SIMPLIFY_MAX_GAP_KM = 1;

/** The source indices that survive the removals, in source order. */
export function keptIndices(length: number, removed: Range[]): Int32Array {
  const out = new Int32Array(length);
  let n = 0;
  let r = 0;
  for (let i = 0; i < length; i++) {
    while (r < removed.length && removed[r]!.to < i) r++;
    if (r < removed.length && removed[r]!.from <= i) continue;
    out[n++] = i;
  }
  return out.subarray(0, n);
}

/** Distance along a line, from its first point. */
function cumulative(lat: Float64Array, lon: Float64Array): Float64Array {
  const out = new Float64Array(lat.length);
  for (let i = 1; i < lat.length; i++) out[i] = out[i - 1]! + haversineKm({ lat: lat[i - 1]!, lon: lon[i - 1]! }, { lat: lat[i]!, lon: lon[i]! });
  return out;
}

// Keyed on the arrays rather than the snapshot, so a trim drag does not remeasure the whole recording.
const fullCache = new WeakMap<Range[], { source: SourceTrack; reversed: boolean; full: FullTrack }>();

/** The untrimmed track (removals applied) in view direction. */
export function fullTrack({ source, edits }: Snapshot): FullTrack {
  const hit = fullCache.get(edits.removed);
  if (hit && hit.source === source && hit.reversed === edits.reversed) return hit.full;
  const srcIndex = keptIndices(source.lat.length, edits.removed).slice();
  if (edits.reversed) srcIndex.reverse();
  const n = srcIndex.length;
  const lat = new Float64Array(n);
  const lon = new Float64Array(n);
  const ele = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const i = srcIndex[k]!;
    lat[k] = source.lat[i]!;
    lon[k] = source.lon[i]!;
    ele[k] = source.ele[i]!;
  }
  const full: FullTrack = { lat, lon, ele, cumKm: cumulative(lat, lon), srcIndex };
  fullCache.set(edits.removed, { source, reversed: edits.reversed, full });
  return full;
}

/** Where the trim sits in `fullTrack`: the first and last positions inside it. */
export function trimInFull(s: Snapshot): { start: number; end: number } {
  const { srcIndex } = fullTrack(s);
  const { start, end } = s.edits.trim;
  const inside = (k: number) => srcIndex[k]! >= start && srcIndex[k]! <= end;
  let a = 0;
  let b = srcIndex.length - 1;
  while (a < b && !inside(a)) a++;
  while (b > a && !inside(b)) b--;
  return { start: a, end: Math.max(0, b) };
}

type Row = { lat: number; lon: number; ele: number; time: number; src: number };

/** Which of the points (source order) point reduction keeps. */
function reduce(points: Row[], toleranceM: number): number[] {
  const kept: number[] = [];
  // Blocks share their boundary point, which is always kept.
  for (let from = 0; from < points.length; from += SIMPLIFY_BLOCK) {
    const mask = simplifyMask(points.slice(from, from + SIMPLIFY_BLOCK + 1), toleranceM);
    for (let k = from === 0 ? 0 : 1; k < mask.length; k++) if (mask[k]) kept.push(from + k);
  }
  const out = kept.slice(0, 1);
  for (let k = 1; k < kept.length; k++) {
    for (let i = out[out.length - 1]! + 1; i < kept[k]!; i++) {
      if (haversineKm(points[out[out.length - 1]!]!, points[i + 1]!) > SIMPLIFY_MAX_GAP_KM) out.push(i);
    }
    out.push(kept[k]!);
  }
  return out;
}

const cache = new WeakMap<Snapshot, View>();

/** The edited track. Memoised per snapshot. */
export function buildView(s: Snapshot): View {
  const hit = cache.get(s);
  if (hit) return hit;
  const { source, edits } = s;
  const rows: Row[] = [];
  const added = (p: Pt): Row => ({ lat: p.lat, lon: p.lon, ele: p.ele ?? NaN, time: NaN, src: -1 });
  const recorded: Row[] = [];
  for (const i of keptIndices(source.lat.length, edits.removed)) {
    if (i >= edits.trim.start && i <= edits.trim.end) recorded.push({ lat: source.lat[i]!, lon: source.lon[i]!, ele: source.ele[i]!, time: source.time[i]!, src: i });
  }
  // Reduced one part at a time, so the points where an extension meets the recording always stay (cuts rely on them).
  for (const part of [edits.extendStart.map(added), recorded, edits.extendEnd.map(added)]) {
    if (edits.simplifyM === null) for (const row of part) rows.push(row);
    else for (const i of reduce(part, edits.simplifyM)) rows.push(part[i]!);
  }
  if (edits.reversed) rows.reverse();
  const lat = Float64Array.from(rows, (r) => r.lat);
  const lon = Float64Array.from(rows, (r) => r.lon);
  const view: View = {
    lat,
    lon,
    ele: Float32Array.from(rows, (r) => r.ele),
    time: Float64Array.from(rows, (r) => r.time),
    srcIndex: Int32Array.from(rows, (r) => r.src),
    cumKm: cumulative(lat, lon),
    full: fullTrack(s),
    trimInFull: trimInFull(s),
    places: edits.places,
  };
  cache.set(s, view);
  return view;
}

/** Distance, climb and counts. As on the server, elevation needs 80% of the points to carry one, and gaps are filled forward. */
export function stats(view: View): Stats {
  const points = view.lat.length;
  const base = { distanceKm: points ? view.cumKm[points - 1]! : 0, points, places: view.places.length };
  const known = view.ele.filter((e) => !Number.isNaN(e));
  if (known.length === 0 || known.length < points * 0.8) return { ...base, gainM: null, lossM: null, minM: null, maxM: null };
  let prev = known[0]!;
  const filled = view.ele.map((e) => (prev = Number.isNaN(e) ? prev : e));
  const { gainM, lossM } = gainLoss(filled);
  let min = Infinity;
  let max = -Infinity;
  for (const e of filled) {
    if (e < min) min = e;
    if (e > max) max = e;
  }
  return { ...base, gainM: Math.round(gainM), lossM: Math.round(lossM), minM: Math.round(min), maxM: Math.round(max) };
}
