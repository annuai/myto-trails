import { requireOptionalNativeModule } from 'expo';

/** One answer from the phone's activity recognition, as the native side sends it (mapped in src/lib/osActivity). */
export type NativeActivity = {
  /** ms since 1970: on iOS when the activity began, on Android when it was reported */
  t: number;
  /** iOS: 0 low, 1 medium, 2 high. Android: 0 to 100. */
  confidence: number;
  /** iOS: any number of these may be set at once */
  stationary?: boolean; walking?: boolean; running?: boolean; automotive?: boolean; cycling?: boolean;
  /** Android: the most probable activity, by its DetectedActivity name */
  type?: string;
};

type Native = {
  addListener(event: 'onActivity', listener: (a: NativeActivity) => void): { remove(): void };
  /** Android: the phone's auto-rotate setting was switched, from quick settings or elsewhere. */
  addListener(event: 'onAutoRotate', listener: (e: { on: boolean }) => void): { remove(): void };
  /** Android only: whether the phone's auto-rotate setting is on. */
  autoRotate?(): boolean;
  /** iOS: the motion coprocessor reports activities. Android: Google Play services is there. */
  isAvailable(): boolean;
  /** Starts the `onActivity` events. Does nothing without the motion permission: this module never asks for it. */
  start(): void;
  stop(): void;
  /** What the phone recorded over the last `seconds`, oldest first. Empty on Android, which keeps no history. */
  recent(seconds: number): Promise<NativeActivity[]>;
};

/** Missing in Expo Go, on the web and in tests: motion detection then works from GPS and the sensors alone. */
export const RideActivityNative = requireOptionalNativeModule<Native>('RideActivity');
