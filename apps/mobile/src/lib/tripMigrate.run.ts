// The part of the move to places that needs the phone: run at every start, and used wherever an old trip arrives.

import { useLegacyLinks } from '@/store/legacySharedLinks';
import { useTrailStore } from '@/store/trails';
import { useTrips, type Trip } from '@/store/trips';
import { legacyRoutesSeen, readLegacyRoutes, removeLegacyRoutes } from './legacyRoutes';
import { normalizeTrip, sharedLinksOf, type LegacyRoute, type TrailPoint } from './tripMigrate';
import { trailStartPoint } from './trailStart';
import { whenHydrated } from './whenHydrated';

/** A trail's start, from the copy saved for offline use. */
export const offlineTrailPoint: TrailPoint = (slug) => {
  const detail = useTrailStore.getState().offline[slug]?.detail;
  return detail ? trailStartPoint(detail) : undefined;
};

/** A trip from outside the store (another phone, a backup) in today's shape. `extra` are routes that came with it. */
export const incomingTrip = (trip: Trip, extra: LegacyRoute[] = []): Trip => {
  const mine = legacyRoutesSeen();
  return normalizeTrip(trip, extra.length || mine ? [...extra, ...(mine ?? [])] : undefined, offlineTrailPoint);
};

/**
 * Finishes what loading the trips could not: days whose routes were unreadable then, trail starts known only from an offline copy, and
 * the shared links. True when nothing still depends on the old routes row, so it is safe to delete; rejects if a save failed.
 */
export async function runTripMigration(): Promise<boolean> {
  // Never act on a store that has not been read: an empty one is not the rider's, and writing it would replace theirs.
  await new Promise<void>((resolve) => { whenHydrated([useTrips, useTrailStore, useLegacyLinks], resolve); });
  const routes = await readLegacyRoutes();
  const before = useTrips.getState().trips;
  const trips = before.map((t) => normalizeTrip(t, routes, offlineTrailPoint));
  // The persisted setState returns the storage write, which is awaited so a failed save is not reported as done.
  if (trips.some((t, i) => t !== before[i])) await (useTrips.setState({ trips }) as unknown);
  if (!routes) return false;
  const links = useLegacyLinks.getState().links;
  const fresh = sharedLinksOf(routes).filter((l) => !links.some((x) => x.id === l.id));
  await (useLegacyLinks.setState({ links: [...links, ...fresh] }) as unknown);
  return true;
}

/** The start-up job: the move above, then the old routes row is deleted straight away, and only if nothing still depends on it. */
export async function finishTripMigration(): Promise<void> {
  if (await runTripMigration()) await removeLegacyRoutes();
}
