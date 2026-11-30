// A GPX file as a place on a trip's day: it sits at the track's start and carries the line to follow from there.

import { recordBytes } from '@moto-trails/domain';
import type { Trip } from '@/store/trips';
import { pathLength } from './geo';
import { parseGpx } from './gpxImport';
import { simplifyTo } from './routePlan';
import type { TripStop } from './tripStops';

/** The most points a stored line keeps. */
export const MAX_LINE_POINTS = 300;
/** A trip with its GPX lines may not pass this: sync refuses a larger record, and a refused trip silently stays on one phone. */
export const MAX_TRIP_BYTES = 14 * 1024;
/** What parseGpx calls a file that names nothing. */
const UNNAMED = 'Imported route';

/** Five decimals is about a metre: finer only makes the trip bigger. */
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** The place a GPX file becomes. Throws, in plain words, when the file has no route. */
export function gpxStop(xml: string, fileName: string | undefined, id: string): TripStop {
  const file = parseGpx(xml);
  const name = (file.name !== UNNAMED ? file.name : fileName?.replace(/\.gpx$/i, '').trim()) || 'GPX track';
  const points = simplifyTo(file.points, MAX_LINE_POINTS).map((p): [number, number] => [round(p.lat), round(p.lng)]);
  const [lat, lng] = points[0]!;
  // The length is of the whole track: the thinned one cuts the bends short.
  return { id, name: name.slice(0, 60), kind: 'other', point: { lat, lng }, line: { kind: 'gpx', points, distanceKm: +(pathLength(file.points) / 1000).toFixed(1) } };
}

/** Whether the trip stays small enough with this place added to that day. */
export function tripHasRoomFor(trip: Trip, dayId: string, stop: TripStop): boolean {
  const days = trip.days?.map((d) => (d.id === dayId ? { ...d, stops: [...(d.stops ?? []), stop] } : d));
  return recordBytes({ ...trip, days }) <= MAX_TRIP_BYTES;
}
