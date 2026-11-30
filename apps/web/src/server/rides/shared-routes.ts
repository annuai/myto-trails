// Routes members shared as a link: read by anyone with the link, deleted by the owner. New ones can no longer be made.

import type { Sql } from "postgres";
import { writeGpx } from "../gpx/write";

const ID = /^[a-z2-9]{10}$/;

/** A latitude and longitude. */
export type SharedPoint = [lat: number, lng: number];
/** A named stop on a shared route. */
export type SharedWaypoint = { name: string; lat: number; lng: number };
/** A shared route: its name, line, stops, length and climb. */
export type SharedRoute = { name: string; points: SharedPoint[]; waypoints: SharedWaypoint[]; distanceKm: number; elevationGainM: number | null };

/** True when the text has the shape of a share link id. */
export const isPublicId = (v: string) => ID.test(v);

/** A shared route by its link id. Null when the id is malformed or unknown. */
export async function getSharedRoute(sql: Sql, id: string): Promise<SharedRoute | null> {
  if (!ID.test(id)) return null;
  const [r] = await sql`select name, points, waypoints, distance_km, elevation_gain_m from shared_route where public_id = ${id}`;
  return r ? { name: r.name, points: r.points, waypoints: r.waypoints, distanceKm: Number(r.distance_km), elevationGainM: r.elevation_gain_m } : null;
}

/** Deletes a shared route if the rider owns it. True when something was deleted. */
export async function deleteSharedRoute(sql: Sql, i: { userId: string; id: string }): Promise<boolean> {
  if (!ID.test(i.id)) return false;
  const rows = await sql`delete from shared_route where public_id = ${i.id} and owner_id = ${i.userId} returning public_id`;
  return rows.length > 0;
}

/** A shared route as a GPX file, with a link back to its page. */
export function sharedRouteGpx(r: SharedRoute, link: string): string {
  return writeGpx({ name: r.name, link, points: r.points.map(([lat, lon]) => ({ lat, lon })), waypoints: r.waypoints.map((w) => ({ name: w.name, lat: w.lat, lon: w.lng })) });
}
