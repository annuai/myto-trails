// The GPX limits and track maths shared by the server (server/gpx/analyze) and the browser editor, so the editor never promises
// an upload the server would refuse. Browser safe: no node imports.

import { GPX_MAX_BYTES, haversineKm } from "@moto-trails/domain";

export { GPX_MAX_BYTES };

/** A latitude and longitude in degrees. */
export type LatLon = { lat: number; lon: number };

/** A track needs at least this many points, or at least MIN_LENGTH_KM. */
export const MIN_POINTS = 50;
export const MIN_LENGTH_KM = 0.5;
export const MAX_LENGTH_KM = 500;
/** The largest believable gap between two neighbouring points. */
export const MAX_JUMP_KM = 5;
export const MAX_SPEED_KMH = 300;
export const MAX_POINTS = 100_000;
/** Below this there is no route to show, however many points there are. */
export const MIN_DISTANCE_KM = 0.05;
/** Elevations outside this range are treated as missing. */
export const ELEVATION_RANGE_M = { min: -500, max: 9000 };
/** The editor opens bigger files than an upload accepts, because trimming and simplifying shrink them. */
export const EDITOR_IMPORT_MAX_BYTES = 25 * 1024 * 1024;
/** `parseGpx`'s tag cap for the editor: a 25 MB recording with times and sensor extensions passes the server's default. */
export const EDITOR_MAX_TAGS = 3_000_000;

const ELEVATION_THRESHOLD_M = 3;
const SMOOTH_WINDOW = 5;

/** Douglas-Peucker on a local equirectangular projection; iterative so 100,000 points cannot overflow the stack. */
export function simplify(points: LatLon[], toleranceM: number): LatLon[] {
  if (points.length < 3) return points.slice();
  const keep = simplifyMask(points, toleranceM);
  return points.filter((_, i) => keep[i] === 1).map((p) => ({ lat: p.lat, lon: p.lon }));
}

/** Which points `simplify` keeps (1), for a caller that must carry elevation and time along. */
export function simplifyMask(points: LatLon[], toleranceM: number): Uint8Array {
  if (points.length < 3) return new Uint8Array(points.length).fill(1);
  const lat0 = points[0]!.lat;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111_320;
  const ky = 110_540;
  const xy = points.map((p) => ({ x: (p.lon - points[0]!.lon) * kx, y: (p.lat - lat0) * ky }));
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = xy[a]!;
    const B = xy[b]!;
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len2 = dx * dx + dy * dy;
    let maxD = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const P = xy[i]!;
      let t = len2 === 0 ? 0 : ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx !== -1 && maxD > toleranceM) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return keep;
}

function smooth(values: number[]): number[] {
  const half = Math.floor(SMOOTH_WINDOW / 2);
  return values.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++) {
      sum += values[j]!;
      count++;
    }
    return sum / count;
  });
}

/**
 * Climb and descent in metres: the elevations are smoothed and changes under 3 m ignored, so GPS jitter does not add up.
 * Every value must be finite (the caller fills gaps).
 */
export function gainLoss(elevations: ArrayLike<number>): { gainM: number; lossM: number } {
  if (elevations.length === 0) return { gainM: 0, lossM: 0 };
  const smoothed = smooth(Array.from(elevations));
  let ref = smoothed[0]!;
  let gain = 0;
  let loss = 0;
  for (const v of smoothed) {
    if (v - ref >= ELEVATION_THRESHOLD_M) {
      gain += v - ref;
      ref = v;
    } else if (ref - v >= ELEVATION_THRESHOLD_M) {
      loss += ref - v;
      ref = v;
    }
  }
  return { gainM: gain, lossM: loss };
}

/** One reason an upload would be refused. `indices` point into the arrays given to `readiness` (the far side of each jump). */
export type ReadinessIssue = {
  code: "too_few_points" | "too_short" | "too_long" | "too_many_points" | "jump" | "too_large" | "invalid_coordinates";
  message: string;
  indices?: number[];
};

/**
 * Every reason the server would refuse this track as an upload; empty means accepted. Mirrors parse then analyzeTrack (repeated
 * neighbouring points count once). `time` is in milliseconds, NaN for none; leave it out when the upload will carry no times.
 */
export function readiness(i: { lat: ArrayLike<number>; lon: ArrayLike<number>; bytes: number; time?: ArrayLike<number> }): ReadinessIssue[] {
  let count = 0;
  let distanceKm = 0;
  let prev = -1;
  let offEarth = false;
  const jumps: number[] = [];
  const fast: number[] = [];
  for (let k = 0; k < i.lat.length; k++) {
    const lat = i.lat[k]!;
    const lon = i.lon[k]!;
    // Also catches NaN, which every comparison below would silently let through.
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) {
      offEarth = true;
      continue;
    }
    if (prev >= 0 && i.lat[prev] === lat && i.lon[prev] === lon) continue;
    if (prev >= 0) {
      const d = haversineKm({ lat: i.lat[prev]!, lon: i.lon[prev]! }, { lat, lon });
      const hours = i.time ? (i.time[k]! - i.time[prev]!) / 3_600_000 : NaN;
      if (d > MAX_JUMP_KM) jumps.push(k);
      else if (hours > 0 && d / hours > MAX_SPEED_KMH) fast.push(k);
      distanceKm += d;
    }
    prev = k;
    count++;
  }

  const issues: ReadinessIssue[] = [];
  const add = (code: ReadinessIssue["code"], message: string, indices?: number[]) => issues.push(indices ? { code, message, indices } : { code, message });
  if (offEarth) add("invalid_coordinates", "Some positions are not on Earth. Export the file again from your recorder.");
  if (count > MAX_POINTS) add("too_many_points", "The track has more than 100,000 points. Reduce the points or trim the track.");
  if (jumps.length) add("jump", "The track jumps more than 5 km between two points. Cut the gap out, or upload each ride on its own.", jumps);
  if (fast.length) add("jump", "Some points imply impossible speeds. Remove the GPS spikes.", fast);
  if (count < MIN_POINTS && distanceKm < MIN_LENGTH_KM) add("too_few_points", "The track is too small. It needs at least 50 points or 500 m, so trim less or use a longer recording.");
  else if (distanceKm < MIN_DISTANCE_KM) add("too_short", "The track barely moves (under 50 m). Use a recording of the ride itself.");
  if (distanceKm > MAX_LENGTH_KM) add("too_long", "The track is longer than 500 km. Trim it, or upload it in parts.");
  if (i.bytes > GPX_MAX_BYTES) add("too_large", "The file is over 5 MB. Reduce the points or trim the track.");
  return issues;
}
