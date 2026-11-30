// Where a trail chosen for a trip day starts: the offline copy first, else the website.

import { trailStartPoint } from './trailStart';
import type { TrailPoint } from './tripMigrate';

type Detail = Parameters<typeof trailStartPoint>[0];
/** The start, or in plain words why it is not known. */
export type TrailStart = { point: { lat: number; lng: number }; why?: undefined } | { point?: undefined; why: string };

export const OFFLINE_START = "No connection, so the trail's start is not known yet. Tap Get the trail start when you are online.";
export const NO_START = 'This trail has no published start, so a ride cannot lead you to it.';
const FAILED = 'Could not get the trail start. Try again in a moment.';

/** Never rejects. `load` asks the website for the trail's detail; its network failures carry status 0 (ApiFailure). */
export async function findTrailStart(slug: string, offline: TrailPoint, load: (slug: string) => Promise<Detail>): Promise<TrailStart> {
  const saved = offline(slug);
  if (saved) return { point: saved };
  try {
    const point = trailStartPoint(await load(slug));
    return point ? { point } : { why: NO_START };
  } catch (e) {
    return { why: (e as { status?: number } | null)?.status === 0 ? OFFLINE_START : FAILED };
  }
}
