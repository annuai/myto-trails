// Finds what a rider usually wants fixed (GPS drift while parked, impossible points) and maps positions to track indices.

import { haversineKm } from "@moto-trails/domain";
import { MAX_JUMP_KM, MAX_SPEED_KMH, type LatLon } from "@/lib/gpx/rules";
import type { View } from "./types";

const DRIFT_RADIUS_KM = 0.03;
const IDLE_SPEED_KMH = 2;
/** Speed is judged over at least this long, so one jittery second does not count as riding. */
const IDLE_WINDOW_MS = 30_000;
/** Slowness only counts as drift near the fix: a long recording pause also looks slow, and must not trim the ride after it. */
const IDLE_MAX_RADIUS_KM = 0.15;
/** Distance walked beyond the straight line from the fix before drift is worth mentioning (riding away straight wanders 0). */
const MIN_WANDER_KM = 0.02;
const OUT_AND_BACK_KM = 0.2;
/** The longest run of bad points that is still treated as a spike rather than a gap in the recording. */
const MAX_SPIKE_RUN = 20;

/** Drift at the ends: `toIndex` is where the ride really starts, `fromIndex` where it really ends, `km` the length to cut. */
export type EndDrift = { start?: { toIndex: number; km: number }; end?: { fromIndex: number; km: number } };

const gapKm = (v: View, a: number, b: number) => haversineKm({ lat: v.lat[a]!, lon: v.lon[a]! }, { lat: v.lat[b]!, lon: v.lon[b]! });

/** How many steps in from one end the track is still sitting at its first (or last) fix. */
function driftRun(v: View, fromEnd: boolean): number {
  const n = v.lat.length;
  const at = (k: number) => (fromEnd ? n - 1 - k : k);
  const msBetween = (a: number, b: number) => Math.abs(v.time[at(b)]! - v.time[at(a)]!);
  let run = 0;
  let later = 1;
  for (let k = 1; k < n; k++) {
    const away = gapKm(v, at(0), at(k));
    if (away > DRIFT_RADIUS_KM) {
      if (away > IDLE_MAX_RADIUS_KM) break;
      later = Math.max(later, k + 1);
      while (later < n - 1 && msBetween(k, later) < IDLE_WINDOW_MS) later++;
      if (later >= n) break;
      const ms = msBetween(k, later);
      // NaN (no times) fails both comparisons, leaving only the radius rule.
      if (!(ms >= IDLE_WINDOW_MS && gapKm(v, at(k), at(later)) / (ms / 3_600_000) < IDLE_SPEED_KMH)) break;
    }
    run = k;
  }
  return run;
}

/** Suggests trimming GPS drift at either end, only when the wandering is large enough to matter. */
export function detectEndDrift(view: View): EndDrift {
  const n = view.lat.length;
  const result: EndDrift = {};
  if (n < 3) return result;
  const total = view.cumKm[n - 1]!;
  const head = driftRun(view, false);
  if (head > 0 && head < n - 2 && view.cumKm[head]! - gapKm(view, 0, head) >= MIN_WANDER_KM) result.start = { toIndex: head, km: view.cumKm[head]! };
  const tail = n - 1 - driftRun(view, true);
  const km = total - view.cumKm[tail]!;
  // The two suggestions never overlap: applying both must leave a track.
  if (tail < n - 1 && tail > (result.start?.toIndex ?? 0) + 1 && km - gapKm(view, tail, n - 1) >= MIN_WANDER_KM) result.end = { fromIndex: tail, km };
  return result;
}

/**
 * View indices of points that look like GPS errors: a jump or impossible speed that comes back within a few points, or a single
 * point more than 200 m out and straight back. A jump that never comes back is a gap, not a spike (cut it instead).
 */
export function findSpikes(view: View): number[] {
  const n = view.lat.length;
  const bad = (a: number, b: number) => {
    const d = gapKm(view, a, b);
    const hours = (view.time[b]! - view.time[a]!) / 3_600_000;
    return d > MAX_JUMP_KM || (hours > 0 && d / hours > MAX_SPEED_KMH);
  };
  const spikes: number[] = [];
  const mark = (from: number, to: number) => {
    for (let i = from; i < to; i++) spikes.push(i);
  };
  let good = 0;
  for (let i = 1; i < n; i++) {
    if (bad(good, i)) {
      let back = i + 1;
      while (back < n && back <= i + MAX_SPIKE_RUN && bad(good, back)) back++;
      if (back < n && back <= i + MAX_SPIKE_RUN) {
        mark(i, back);
        i = back;
      } else if (i <= MAX_SPIKE_RUN && n - i > i && spikes.length === 0) {
        // The recording began somewhere else (a stale first fix), so the stub before the jump is the error.
        mark(0, i);
      } else if (n - i <= MAX_SPIKE_RUN) {
        mark(i, n);
        break;
      }
    } else if (i + 1 < n) {
      const out = gapKm(view, good, i);
      const back = gapKm(view, i, i + 1);
      if (out > OUT_AND_BACK_KM && back > OUT_AND_BACK_KM && gapKm(view, good, i + 1) < Math.min(out, back) / 2) {
        spikes.push(i);
        i++;
      }
    }
    good = i;
  }
  return spikes;
}

/** The track point closest to a position; index -1 for an empty track. */
export function nearestIndex(view: View, at: LatLon): { index: number; distanceM: number } {
  const kx = Math.cos((at.lat * Math.PI) / 180);
  let index = -1;
  let best = Infinity;
  for (let i = 0; i < view.lat.length; i++) {
    const dx = (view.lon[i]! - at.lon) * kx;
    const dy = view.lat[i]! - at.lat;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      index = i;
    }
  }
  return { index, distanceM: index < 0 ? Infinity : haversineKm(at, { lat: view.lat[index]!, lon: view.lon[index]! }) * 1000 };
}

/** The index whose distance along the track is closest to `km`; -1 for an empty track. */
export function indexAtKm(cumKm: ArrayLike<number>, km: number): number {
  let lo = 0;
  let hi = cumKm.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumKm[mid]! < km) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && km - cumKm[lo - 1]! <= cumKm[lo]! - km ? lo - 1 : hi;
}
