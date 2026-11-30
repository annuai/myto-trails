/** Android only: while the live ride screen is on show, the app turns it from gravity (`lib/rideOrientation`), so a bump does not. */
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Dimensions, Platform, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { requireOptionalNativeModule } from 'expo';
import { Accelerometer } from 'expo-sensors';
import { RideActivityNative } from '../../../modules/ride-activity';
import { startRideRotation, type RotationPhone } from './rideRotationSession';

/** Android's width, in dp, from which a screen counts as large. */
const LARGE_SCREEN_DP = 600;

function androidPhone(): RotationPhone | undefined {
  const activity = RideActivityNative;
  // A build made before these native modules were added has neither, and importing the library there throws.
  if (!activity?.autoRotate || !requireOptionalNativeModule('ExpoScreenOrientation')) return undefined;
  const so = require('expo-screen-orientation') as typeof import('expo-screen-orientation'); // eslint-disable-line @typescript-eslint/no-require-imports -- loaded only once the native module is known to be there
  return {
    appActive: () => AppState.currentState === 'active',
    onAppActive: (listener) => { const sub = AppState.addEventListener('change', (s) => listener(s === 'active')); return () => sub.remove(); },
    autoRotate: () => activity.autoRotate!(),
    onAutoRotate: (listener) => { const sub = activity.addListener('onAutoRotate', (e) => listener(e.on)); return () => sub.remove(); },
    side: async () => {
      const now = await so.getOrientationAsync();
      // The ride is never drawn upside down, and an unknown answer is treated as upright.
      return now === so.Orientation.LANDSCAPE_LEFT ? 'LANDSCAPE_LEFT' : now === so.Orientation.LANDSCAPE_RIGHT ? 'LANDSCAPE_RIGHT' : 'PORTRAIT_UP';
    },
    lock: (side) => so.lockAsync(so.OrientationLock[side]),
    unlock: () => so.unlockAsync(),
    // No setUpdateInterval here: the phone has one accelerometer rate for all listeners, and changing it would resize the windows crash
    // detection judges (lib/shakeSensor). Whatever it is set to, or Android's default if nothing set it, samples come well inside GAP_MS.
    // The sensor's own clock is used, as the phone's wall clock can jump and a busy app delivers samples in bunches.
    samples: (listener) => { const sub = Accelerometer.addListener(({ x, y, z, timestamp }) => listener({ x, y, z, t: timestamp * 1000 })); return () => sub.remove(); },
  };
}

/** Holds the screen's orientation while this screen has focus. A turn takes longer to be believed while `moving`. */
export function useRideRotation(moving: boolean): void {
  const movingRef = useRef(moving);
  useEffect(() => { movingRef.current = moving; }, [moving]);
  useWindowDimensions(); // redraws when a folding phone opens or shuts, so the size below is read again
  const screen = Dimensions.get('screen');
  // Android 16 ignores an app's orientation on large screens, and one that is landscape by nature has its sensor axes the other way round.
  const handset = Platform.OS === 'android' && Math.min(screen.width, screen.height) < LARGE_SCREEN_DP;
  useFocusEffect(useCallback(() => {
    if (!handset) return;
    const phone = androidPhone();
    return phone ? startRideRotation(phone, () => movingRef.current) : undefined;
  }, [handset]));
}
