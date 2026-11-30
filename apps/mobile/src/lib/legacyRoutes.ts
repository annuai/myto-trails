// Reads the saved routes of older versions straight from the phone's storage, without the store that used to own them.

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LegacyRoute } from './tripMigrate';

/** The storage row the saved routes were kept in. */
export const LEGACY_ROUTES_KEY = 'myto-routes';

let seen: LegacyRoute[] | undefined;
/** The routes of the last successful read, for code that cannot wait (sync applying another phone's trip, a restore). */
export const legacyRoutesSeen = () => seen;

/**
 * The saved routes: empty when there never were any, and undefined when they are there but cannot be read (Android refuses a very
 * large row) or understood. Undefined means "try again later and keep everything", never "there are none". Never throws.
 */
export async function readLegacyRoutes(): Promise<LegacyRoute[] | undefined> {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_ROUTES_KEY);
    if (raw === null) return (seen = []);
    const routes: unknown = (JSON.parse(raw) as { state?: { routes?: unknown } } | null)?.state?.routes;
    if (!Array.isArray(routes)) return undefined;
    return (seen = routes.filter((r): r is LegacyRoute => typeof r === 'object' && r !== null && typeof (r as LegacyRoute).id === 'string'));
  } catch {
    return undefined;
  }
}

/** Deletes the old row, only once nothing depends on it. The routes already read stay known until the app closes, for trips arriving later. */
export const removeLegacyRoutes = () => AsyncStorage.removeItem(LEGACY_ROUTES_KEY);

/** For Erase all: forgets the saved routes, here and on the phone, and returns what there was. Never throws. */
export async function eraseLegacyRoutes(): Promise<LegacyRoute[]> {
  const routes = await readLegacyRoutes();
  await removeLegacyRoutes().catch(() => undefined);
  seen = [];
  return routes ?? [];
}
