import { Platform } from 'react-native';
import { Pedometer } from 'expo-sensors';
import { RideActivityNative, type NativeActivity } from '../../modules/ride-activity';
import type { OsActivity, OsReading } from './motionFusion';

/**
 * The phone's own activity recognition (modules/ride-activity) for motion detection. The motion permission is the step counter's, so
 * it is read and asked through expo-sensors. Only `requestActivityPermission` may raise the system prompt.
 */
export type ActivityPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

// The phone reports on change (iOS) or when it likes (Android); the detector forgets a reading after 20 s. So the last one is repeated.
const REPEAT_MS = 5_000;
// Not for ever: a reading this long without a word from the phone is no longer news.
const REPEAT_FOR_MS = 90_000;

const IOS_CONF = [0.33, 0.66, 1];
const ANDROID: Record<string, OsActivity> = { IN_VEHICLE: 'automotive', ON_BICYCLE: 'cycling', ON_FOOT: 'walking', WALKING: 'walking', RUNNING: 'walking', STILL: 'stationary' };

/** One native answer in the detector's words. `t` is when the detector should take it to have been said. */
export function toReading(n: NativeActivity, t: number = n.t): OsReading {
  if (n.type !== undefined) return { t, activity: ANDROID[n.type] ?? 'unknown', conf: Math.max(0, Math.min(1, n.confidence / 100)) };
  const conf = IOS_CONF[n.confidence] ?? 0;
  // Stationary and automotive together is a vehicle standing still: a red light.
  if (n.stationary && n.automotive) return { t, activity: 'stationary', conf, inVehicle: true };
  const activity: OsActivity = n.automotive ? 'automotive' : n.cycling ? 'cycling' : n.walking || n.running ? 'walking' : n.stationary ? 'stationary' : 'unknown';
  return { t, activity, conf };
}

/** Whether this phone can report activities at all: not on the web, in Expo Go, or on Android without Google Play services. */
export function activitySupported(): boolean {
  if (Platform.OS === 'web' || !RideActivityNative) return false;
  try { return RideActivityNative.isAvailable(); } catch { return false; }
}

type Response = { granted: boolean; status: string };
const answer = (p: Response): ActivityPermission => (p.granted ? 'granted' : p.status === 'undetermined' ? 'undetermined' : 'denied');

/** What the rider has already said about motion data, without asking. */
export async function activityPermission(): Promise<ActivityPermission> {
  if (!activitySupported()) return 'unsupported';
  try { return answer(await Pedometer.getPermissionsAsync()); } catch { return 'unsupported'; }
}

/** Raises the system's motion prompt. Called only after the explainer on the Ride screen. */
export async function requestActivityPermission(): Promise<ActivityPermission> {
  if (!activitySupported()) return 'unsupported';
  try { return answer(await Pedometer.requestPermissionsAsync()); } catch { return 'unsupported'; }
}

// Two watchers can overlap for a moment (an unfinished ride resumed), so the native updates stop with the last one only.
let watchers = 0;

/** Calls `listener` with each reading until the returned function is called. Does nothing without the permission; never asks. */
export function startActivity(listener: (r: OsReading) => void): () => void {
  let done = false;
  let stop: (() => void) | undefined;
  void (async () => {
    if ((await activityPermission()) !== 'granted' || done) return;
    const native = RideActivityNative!;
    let last: OsReading | undefined;
    let heardAt = 0;
    const sub = native.addListener('onActivity', (n) => { heardAt = Date.now(); last = toReading(n, heardAt); listener(last); });
    const repeat = setInterval(() => { const now = Date.now(); if (last && now - heardAt <= REPEAT_FOR_MS) listener({ ...last, t: now }); }, REPEAT_MS);
    watchers++;
    stop = () => { clearInterval(repeat); sub.remove(); if (--watchers === 0) native.stop(); };
    native.start();
  })().catch(() => undefined); // activity readings are a help: GPS and the sensors carry on without them
  return () => { done = true; stop?.(); stop = undefined; };
}

/** What the phone recorded over the last `ms`, oldest first, each at the time it began. iOS only; empty without the permission. */
export async function recentActivity(ms: number): Promise<OsReading[]> {
  // Asking iOS for history before the rider has answered would raise the prompt, so the permission is read first.
  if (Platform.OS !== 'ios' || (await activityPermission()) !== 'granted') return [];
  try { return (await RideActivityNative!.recent(ms / 1000)).map((n) => toReading(n)); } catch { return []; }
}
