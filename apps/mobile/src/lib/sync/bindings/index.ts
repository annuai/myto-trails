// Every collection that syncs, bound to its store. Not here, and never synced: sign-in and sync keys, outboxes, trip leg progress,
// legacy shared links. Photo, voice and document files are not records: ../media sends them, and only when switched on.

import { useAlarms } from '@/store/alarms';
import { useAppearance } from '@/store/appearance';
import { useFuel } from '@/store/fuel';
import { useJournal } from '@/store/journal';
import { useMarks } from '@/store/marks';
import { useMyBikeStore } from '@/store/myBike';
import { useNotifications } from '@/store/notifications';
import { usePlaces } from '@/store/places';
import { useProfile } from '@/store/profile';
import { useRegion } from '@/store/region';
import { useRides } from '@/store/rides';
import { useSavedDestinations } from '@/store/savedDestinations';
import { useRoutePrefs } from '@/store/routePrefs';
import { useSyncLocal } from '@/store/syncLocal';
import { useTodos } from '@/store/todos';
import { useTrips } from '@/store/trips';
import type { Binding } from '../binding';
import { fuelBinding, journalEntryBinding, journalTitleBinding } from './journal';
import { badgesBinding, bikeBinding, contactBinding, documentBinding, licenceBinding, medicalBinding, placeBinding, savedPlaceBinding, vehicleBinding } from './profile';
import { rideBinding, todoBinding, tripBinding } from './records';
import { settingsBinding } from './settings';

export const syncBindings: Binding[] = [
  rideBinding, tripBinding, todoBinding, fuelBinding, journalEntryBinding, journalTitleBinding, contactBinding, licenceBinding,
  vehicleBinding, medicalBinding, bikeBinding, placeBinding, documentBinding, settingsBinding, badgesBinding, savedPlaceBinding,
];

/** Every store the bindings read. None may be compared before it has been read from the phone: unread looks like deleted. */
export const boundStores = [
  useRides, useTrips, useTodos, useFuel, useJournal, useProfile, useMyBikeStore, usePlaces, useMarks,
  useAppearance, useRegion, useRoutePrefs, useAlarms, useNotifications, useSyncLocal, useSavedDestinations,
] as const;

type Subscribable<S> = { subscribe(f: (s: S, prev: S) => void): () => void };
const on = <S>(store: Subscribable<S>, parts: (s: S) => unknown[]) => (edited: () => void) =>
  store.subscribe((s, prev) => { const before = parts(prev); if (parts(s).some((x, i) => x !== before[i])) edited(); });

const watchers = [
  on(useRides, (s) => [s.rides]), on(useTrips, (s) => [s.trips]), on(useTodos, (s) => [s.todos]), on(useFuel, (s) => [s.history]),
  on(useJournal, (s) => [s.entries, s.titles]), on(useProfile, (s) => [s.licence, s.vehicle, s.contacts, s.medical, s.photos]),
  on(useMyBikeStore, (s) => [s.bike]), on(usePlaces, (s) => [s.home, s.work]), on(useMarks, (s) => [s.held, s.services]),
  on(useAppearance, (s) => [s.inverted, s.mapTilt]), on(useRegion, (s) => [s.unit, s.home]),
  on(useRoutePrefs, (s) => [s.avoidHighways, s.avoidTolls, s.avoidFerries, s.smallerRoads, s.allowUnpaved]),
  on(useAlarms, (s) => [s.settings]),
  // Only the choices: the reminder list and the inbox change all the time and do not sync.
  on(useNotifications, (s) => [s.prefs]),
  on(useSavedDestinations, (s) => [s.places]),
];

/** Calls `edited` when something that syncs changes. Returns the unsubscribe. */
export function watchSynced(edited: () => void): () => void {
  const offs = watchers.map((w) => w(edited));
  return () => offs.forEach((off) => off());
}
