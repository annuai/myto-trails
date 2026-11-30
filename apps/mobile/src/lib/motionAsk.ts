import { useMotionAsk } from '@/store/motionAsk';
import { activityPermission } from './osActivity';

/** Whether to explain the motion permission now: not shown before, and the system has not been asked. */
export async function motionAskDue(): Promise<boolean> {
  try {
    // "Start trip" can reach this before storage is read, and an unread flag looks like never shown.
    if (!useMotionAsk.persist.hasHydrated()) await useMotionAsk.persist.rehydrate();
    return !useMotionAsk.getState().askedMotion && (await activityPermission()) === 'undetermined';
  } catch { return false; } // never in the way of starting a ride
}
