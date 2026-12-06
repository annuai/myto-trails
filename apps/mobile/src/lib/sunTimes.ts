import type { LatLng } from './geo';

const DAY = 86_400_000;
const MIN = 60_000;
const rad = Math.PI / 180;
/** Arrival this close to sunrise or sunset is worth a word; further away the chip stays hidden. */
export const SUN_WINDOW_MIN = 10;

/** Sunrise and sunset (ms) for the solar day around `dayMs` at a place, by the standard sunrise equation, good to about a minute. Missing in polar day or night. */
export function sunEvents(p: LatLng, dayMs: number): { rise?: number; set?: number } {
  const jd = dayMs / DAY + 2440587.5;
  const n = Math.ceil(jd - 2451545.0 + 0.0008);
  const jStar = n - p.lng / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const lambda = (M + C + 180 + 102.9372) % 360;
  const transit = 2451545.0 + jStar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lambda * rad);
  const sinDec = Math.sin(lambda * rad) * Math.sin(23.4397 * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosW = (Math.sin(-0.833 * rad) - Math.sin(p.lat * rad) * sinDec) / (Math.cos(p.lat * rad) * cosDec);
  if (!Number.isFinite(cosW) || Math.abs(cosW) > 1) return {};
  const w = Math.acos(cosW) / rad;
  const ms = (j: number) => Math.round((j - 2440587.5) * DAY);
  return { rise: ms(transit - w / 360), set: ms(transit + w / 360) };
}

export type SunArrival = { event: 'sunrise' | 'sunset'; /** Minutes after the event (negative: before it). */ minutes: number };

/**
 * How an arrival time sits against the sun at the destination: the nearest sunrise or sunset when it is within the window, else `undefined`.
 * Yesterday's, today's and tomorrow's are all tried, since a long ride can cross midnight at the other end.
 */
export function sunArrival(arriveMs: number, at: LatLng, windowMin = SUN_WINDOW_MIN): SunArrival | undefined {
  let best: SunArrival | undefined;
  for (const shift of [-1, 0, 1]) {
    const e = sunEvents(at, arriveMs + shift * DAY);
    for (const [event, t] of [['sunrise', e.rise], ['sunset', e.set]] as const) {
      if (t === undefined) continue;
      const minutes = Math.round((arriveMs - t) / MIN);
      if (Math.abs(minutes) <= windowMin && (!best || Math.abs(minutes) < Math.abs(best.minutes))) best = { event, minutes };
    }
  }
  return best;
}

export function sunArrivalText(s: SunArrival): string {
  if (Math.abs(s.minutes) <= 1) return `You will reach it at ${s.event}`;
  return `You will reach it ${Math.abs(s.minutes)} min ${s.minutes < 0 ? 'before' : 'after'} ${s.event}`;
}
