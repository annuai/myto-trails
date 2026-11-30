import { arriveCheckin } from '@/api/checkins';
import { deleteSharedRoute } from '@/api/sharedRoutes';
import { eraseLegacyRoutes } from '@/lib/legacyRoutes';
import { sharedLinksOf } from '@/lib/tripMigrate';
import { traceDelete } from '@/lib/motionTraceFile';
import { eraseDocumentPhotos } from '@/lib/backup/device';
import { signOut } from '@/lib/signIn';
import { useCompanion } from '@/store/companion';
import { useCrash } from '@/store/crash';
import { useFixitCopy } from '@/fixit/content';
import { wipeArt } from '@/fixit/artCache';
import { resetQuickPosition } from '@/features/home/quickPosition';
import { useFixit } from '@/store/fixit';
import { useFuel } from '@/store/fuel';
import { useJournal } from '@/store/journal';
import { useMarks } from '@/store/marks';
import { useSeen } from '@/store/seen';
import { usePillion } from '@/store/pillion';
import { useStory } from '@/store/story';
import { useLegacyLinks } from '@/store/legacySharedLinks';
import { useLegDirections } from '@/store/legDirections';
import { useLegs } from '@/store/legs';
import { useHomeOffer } from '@/store/homeOffer';
import { useNotifications } from '@/store/notifications';
import { usePlaces } from '@/store/places';
import { useProfile } from '@/store/profile';
import { useRegion } from '@/store/region';
import { useRides } from '@/store/rides';
import { useTodos } from '@/store/todos';
import { useTrailStore } from '@/store/trails';
import { useTrips } from '@/store/trips';
import { eraseCloudCopy } from '@/api/sync';
import { forgetSync } from '@/store/syncKey';
import { useSyncLocal } from '@/store/syncLocal';

/** How long signing out waits for the cloud copy to be deleted. */
export const CLOUD_ERASE_WAIT_MS = 8000;

/** True when `work` succeeded in time. Never rejects. */
const within = (work: Promise<unknown>, ms: number): Promise<boolean> => new Promise((done) => {
  const timer = setTimeout(() => done(false), ms);
  work.then(() => true, () => false).then((ok) => { clearTimeout(timer); done(ok); });
});

/**
 * Erase all my data: everything this app keeps on the phone, and what is on the server because of it. An open check-in is closed (so
 * nobody is told the rider is overdue) and shared route links stop working. The account itself stays; deleting that is a separate step.
 * The phone is wiped at once; signing out follows. Resolves false when the cloud copy could not be confirmed deleted.
 */
export function eraseEverything(token: string | null): Promise<boolean> {
  const checkin = useCompanion.getState().checkin;
  if (token && checkin) void arriveCheckin(token, checkin.id).catch(() => undefined);
  const stopLink = (id: string) => { if (token) void deleteSharedRoute(token, id).catch(() => undefined); };
  const listed = useLegacyLinks.getState().links.map((l) => l.id);
  listed.forEach(stopLink);
  // The saved routes of an older version are still on the phone when no start could finish moving them: they go too, and any link only
  // they know of is stopped first, or erasing would leave it working with nothing left to stop it from.
  void eraseLegacyRoutes().then((routes) => sharedLinksOf(routes).filter((l) => !listed.includes(l.id)).forEach((l) => stopLink(l.id)));
  // The cloud copy goes with the phone's data (the rider asked for everything to be erased); the phone forgets it ever synced.
  const cloud = token ? within(eraseCloudCopy(token), CLOUD_ERASE_WAIT_MS) : null;
  // Resets sync and deletes its key at once; signOut below only gets there after the cloud calls have been made.
  void forgetSync();
  eraseDocumentPhotos();
  useJournal.getState().wipe();
  useMarks.getState().wipe();
  useStory.getState().wipe();
  usePillion.getState().wipe();
  useSeen.setState({ played: {}, last: {} });
  useNotifications.getState().wipe();
  useCompanion.getState().wipe();
  useCrash.getState().setEnabled(false);
  useLegacyLinks.getState().wipe();
  useTrips.getState().wipe();
  useLegs.getState().clear();
  useLegDirections.getState().wipe();
  useFuel.getState().wipe();
  useFixit.getState().wipe();
  useFixitCopy.getState().clear();
  void wipeArt();
  traceDelete();
  useProfile.getState().wipe();
  useRegion.getState().wipe();
  useTodos.setState({ todos: [] });
  useRides.setState({ rides: [] });
  useTrailStore.getState().clear();
  // signOut (below) sends the standing opt-out with the old token first, then revokes it and forgets the choice.
  usePlaces.setState({ home: undefined, work: undefined, endStrikes: { home: 0, work: 0 }, cleared: undefined });
  useHomeOffer.getState().clear();
  resetQuickPosition();
  // Last: the wipes above are stamped as setting changes, and would later overwrite another phone's settings.
  useSyncLocal.getState().reset();
  if (!cloud) { void signOut(); return Promise.resolve(true); }
  // After the cloud delete: signOut revokes the token, and a delete still on its way would be refused and the copy left behind.
  return cloud.then((gone) => { void signOut(); return gone; });
}
