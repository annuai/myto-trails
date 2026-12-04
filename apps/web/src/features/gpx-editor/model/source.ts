// Turns a parsed file into the editor's source track, and joins two of them.

import type { ParseResult } from "@/lib/gpx/parse";
import { ELEVATION_RANGE_M } from "@/lib/gpx/rules";
import type { Place, SourceTrack } from "./types";

/** A place id that stays unique across restored sessions. Not crypto.randomUUID: it is missing on plain-http dev hosts. */
export const newPlaceId = () => `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Joins the segments, drops consecutive repeats (as the server does) and gives each waypoint an id. */
export function fromParsed(parsed: Extract<ParseResult, { ok: true }>): { source: SourceTrack; places: Place[] } {
  const size = parsed.tracks.reduce((n, t) => n + t.length, 0);
  const lat = new Float64Array(size);
  const lon = new Float64Array(size);
  const ele = new Float32Array(size);
  const time = new Float64Array(size);
  const segmentStarts: number[] = [];
  let n = 0;
  for (const segment of parsed.tracks) {
    const first = n;
    for (const p of segment) {
      if (n > 0 && lat[n - 1] === p.lat && lon[n - 1] === p.lon) continue;
      lat[n] = p.lat;
      lon[n] = p.lon;
      // The server treats impossible elevations as missing, so they are never shown or exported.
      ele[n] = p.ele !== undefined && p.ele >= ELEVATION_RANGE_M.min && p.ele <= ELEVATION_RANGE_M.max ? p.ele : NaN;
      time[n] = p.time ?? NaN;
      n++;
    }
    if (n > first) segmentStarts.push(first);
  }
  return {
    source: { lat: lat.slice(0, n), lon: lon.slice(0, n), ele: ele.slice(0, n), time: time.slice(0, n), segmentStarts, name: parsed.name?.trim() ?? "", fileCount: 1 },
    places: parsed.waypoints.map((w) => ({ id: newPlaceId(), lat: w.lat, lon: w.lon, name: w.name, ...(w.desc ? { note: w.desc } : {}) })),
  };
}

/** `b` after `a`, keeping `a`'s name. A first point of `b` that repeats the last of `a` is dropped. */
export function appendSource(a: SourceTrack, b: SourceTrack): SourceTrack {
  const al = a.lat.length;
  const skip = al > 0 && b.lat.length > 0 && a.lat[al - 1] === b.lat[0] && a.lon[al - 1] === b.lon[0] ? 1 : 0;
  const size = al + b.lat.length - skip;
  const join = <T extends Float64Array | Float32Array>(out: T, x: T, y: T): T => {
    out.set(x, 0);
    out.set(y.subarray(skip), x.length);
    return out;
  };
  const starts = b.segmentStarts.map((s) => al + Math.max(0, s - skip)).filter((s) => s < size);
  return {
    lat: join(new Float64Array(size), a.lat, b.lat),
    lon: join(new Float64Array(size), a.lon, b.lon),
    ele: join(new Float32Array(size), a.ele, b.ele),
    time: join(new Float64Array(size), a.time, b.time),
    segmentStarts: [...new Set([...a.segmentStarts, ...starts])],
    name: a.name,
    fileCount: a.fileCount + b.fileCount,
  };
}
