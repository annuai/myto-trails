// The stops along a trip's day.

import type { Status } from '@/ui/Chip';
import { clockLabel } from './community';
import type { DayTrail, TripDay } from './tripPlan';

/** What a stop is for: fuel, food, a place to stay, a view or other. */
export type StopKind = 'fuel' | 'food' | 'stay' | 'view' | 'other';
/** The stop kinds with their labels. */
export const STOP_KINDS: { kind: StopKind; label: string }[] = [
  { kind: 'fuel', label: 'Fuel' }, { kind: 'food', label: 'Food' }, { kind: 'stay', label: 'Stay' }, { kind: 'view', label: 'Viewpoint' }, { kind: 'other', label: 'Other' },
];

/**
 * A line a place carries, followed once the rider reaches it: a published trail (its access status kept as it was when chosen) or an
 * imported GPX track, as [lat, lng] pairs.
 */
export type TripLine =
  | { kind: 'trail'; slug: string; status: Status; statusLabel: string }
  | { kind: 'gpx'; points: [number, number][]; distanceKm: number };

/**
 * A place on a day of a trip. `etaMin` is the rider's own estimate of minutes into the day's ride, not a calculated time.
 * The collection sync registry calls a trip with any of `point`, `detail`, `via` or `line` version 2: tell it about new fields.
 */
export type TripStop = {
  id: string; name: string; kind: StopKind; etaMin?: number;
  /** Where it is. A stop typed by name only has none until the rider finds it on the map. */
  point?: { lat: number; lng: number };
  /** The second line of a place search result: town, state. */
  detail?: string;
  /** Pass through: it steers the road, and the app never asks about arriving. */
  via?: boolean;
  line?: TripLine;
};

/** A published trail as a place at its start, when the start is known. */
export const trailStop = (t: DayTrail, point: TripStop['point'], id: string): TripStop =>
  ({ id, name: t.name, kind: 'other', ...(point ? { point: { lat: point.lat, lng: point.lng } } : {}), line: { kind: 'trail', slug: t.slug, status: t.status, statusLabel: t.statusLabel } });

/** A day's stops with one more added at the end. */
export const addStop = (stops: TripStop[] | undefined, stop: TripStop): TripStop[] => [...(stops ?? []), stop];
/** A day's stops without the given one. */
export const removeStop = (stops: TripStop[], id: string): TripStop[] => stops.filter((s) => s.id !== id);

/** One place up (-1) or down (1). At either end, or for an unknown stop, the list is returned as it was. */
export function moveStop(stops: TripStop[], id: string, dir: -1 | 1): TripStop[] {
  const i = stops.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= stops.length) return stops;
  const out = [...stops];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** The list with the stop at `from` moved to `to`. A position outside the list leaves it as it was. */
export function moveStopTo<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = list.slice();
  out.splice(to, 0, out.splice(from, 1)[0]!);
  return out;
}

/** The clock time a stop is expected at, from the day's start time (minutes after midnight). Nothing when there is no estimate. */
export const stopClock = (startTime: number, etaMin?: number): string | undefined => (etaMin === undefined ? undefined : clockLabel((startTime + etaMin) % 1440));

/** Days for a copy of a trip: new ids all round, same notes and stops. */
export const copyDays = (days: TripDay[], newId: () => string): TripDay[] =>
  days.map((d) => ({ ...d, id: newId(), ...(d.stops ? { stops: d.stops.map((s) => ({ ...s, id: newId() })) } : {}) }));
