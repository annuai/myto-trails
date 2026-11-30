// What the trip pages say about a day's places, and the changes they make to them. Pure.

import { dayTitle, type TripDay } from './tripPlan';
import { STOP_KINDS, type TripStop } from './tripStops';
import { asText, distanceKm } from './units';

/** A published trail whose start is not known yet: rides step over it until it is. */
export const needsTrailStart = (s: TripStop): boolean => s.line?.kind === 'trail' && !s.point;
/** A place typed by name only (an older trip), which the rider can find on the map. */
export const needsSpot = (s: TripStop): boolean => !s.line && !s.point;

/** The line under a place's name. */
export function placeDetail(s: TripStop, finding = false): string {
  if (s.line?.kind === 'trail') return s.point ? 'Trail' : finding ? 'Trail · Finding the start…' : 'Trail · Start not known yet';
  if (s.line?.kind === 'gpx') return `GPX track · ${asText(distanceKm(s.line.distanceKm))}`;
  if (!s.point) return 'Not on the map yet';
  const kind = s.kind === 'other' ? undefined : STOP_KINDS.find((k) => k.kind === s.kind)?.label;
  return [kind, s.detail].filter(Boolean).join(' · ') || 'Place';
}

/** A day's row on a longer trip: its title, how many places and its note. */
export function daySummary(day: TripDay): string {
  const n = day.stops?.length ?? 0;
  // A day of pass-through places only has no title, and must not read as empty.
  return [dayTitle(day), n > 1 || (n === 1 && !dayTitle(day)) ? `${n} ${n === 1 ? 'place' : 'places'}` : undefined, day.note].filter(Boolean).join(' · ') || 'Add places';
}

/** The list with one place changed. An unknown id (removed meanwhile) leaves it as it was. */
export const patchStop = (stops: TripStop[], id: string, patch: Partial<Omit<TripStop, 'id'>>): TripStop[] =>
  stops.map((s) => (s.id === id ? { ...s, ...patch } : s));
