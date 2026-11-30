// Seeded random sync records for the property tests, so a failure repeats from its seed (no property-test library is installed).
import type { LiveSide, SyncSide } from "./merge";

export function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)]!;
  return { next, int, pick };
}
export type Rng = ReturnType<typeof rng>;

// Small value pools on purpose: ties in time, device and content are where merge rules break.
const side = (r: Rng, data: Record<string, unknown> | null): SyncSide => ({ v: 1 + r.int(2), updatedAt: r.int(4), deviceId: r.pick(["phone-aaaa", "phone-bbbb", "phone-cccc"]), data });

export const lwwSide = (r: Rng): SyncSide => side(r, r.int(5) === 0 ? null : { title: r.pick(["a", "b", "c"]), ...(r.int(2) ? { done: r.int(2) === 1 } : {}) });

export function settingsSide(r: Rng): LiveSide {
  const fields: Record<string, unknown> = {};
  for (const k of ["region.unit", "region.home", "appearance.mapTilt", "alarms.trip:t1"]) {
    if (r.int(2)) fields[k] = { at: r.int(3), ...(r.int(4) ? { v: r.pick(["km", "mi", true, false, null]) } : {}) };
  }
  return side(r, { fields, ...(r.int(4) === 0 ? { extra: r.pick(["x", "y"]) } : {}) }) as LiveSide;
}

export function badgesSide(r: Rng): LiveSide {
  const held: Record<string, number> = {};
  for (const k of ["first", "hundred", "night"]) if (r.int(2)) held[k] = 1 + r.int(5);
  return side(r, { held, services: r.int(4), ...(r.int(4) === 0 ? { extra: r.pick([1, 2]) } : {}) }) as LiveSide;
}
