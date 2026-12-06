// What the Dash's ride ticket prints: pure, so the slip's wording is tested apart from its drawing.
import type { Ride } from '@/store/rides';
import { MONTHS } from '@/lib/dates';
import { asText, distanceKm, durationParts, speedKmh } from '@/lib/units';

const pad = (n: number) => String(n).padStart(2, '0');
/** A time of day as a ticket prints it: 24-hour, `18:42`. */
const hhmm = (ms: number) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/**
 * The ride's number among the rider's real rides, oldest first (the first ride is No. 1), so the slips count up like a ticket roll.
 * Sample and simulated rides are not counted and get no number.
 */
export function ticketNumber(ride: Ride, rides: readonly Ride[]): number | undefined {
  if (ride.sample || ride.simulated) return undefined;
  return rides.filter((r) => !r.sample && !r.simulated && r.startedAt <= ride.startedAt).length;
}

export type TicketLine = { label: string; value: string };

/** The slip's header and its lines: when it was out, then time, distance and top speed in the rider's units. */
export function ticketText(ride: Ride, rides: readonly Ride[]): { stamp: string; serial: string | undefined; lines: TicketLine[] } {
  const d = new Date(ride.startedAt);
  const end = ride.startedAt + (ride.durationSec + (ride.pausedSec ?? 0)) * 1000;
  const n = ticketNumber(ride, rides);
  return {
    stamp: `${d.getDate()} ${MONTHS[d.getMonth()]} · ${hhmm(ride.startedAt)}`,
    serial: n ? `No. ${String(n).padStart(4, '0')}` : undefined,
    lines: [
      { label: 'Out', value: `${hhmm(ride.startedAt)} → ${hhmm(end)}` },
      { label: 'Time', value: asText(durationParts(ride.durationSec)) },
      { label: 'Distance', value: asText(distanceKm(ride.distanceKm)) },
      { label: 'Top speed', value: asText(speedKmh(ride.maxKmh)) },
    ],
  };
}
