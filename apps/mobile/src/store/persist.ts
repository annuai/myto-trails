import AsyncStorage from '@react-native-async-storage/async-storage';
import { createJSONStorage } from 'zustand/middleware';
import { chunked } from './chunkedStorage';

// On the web this is localStorage, on the phone the app's private storage.
// Documents are kept here unencrypted for now; move them to secure storage before release (docs/16 §9).
export const storage = createJSONStorage(() => AsyncStorage);

/** For a store that grows with the rider's data (rides carry every GPS point): see `chunked` for the Android row limit it avoids. */
export const bigStorage = createJSONStorage(() => chunked(AsyncStorage, undefined, (key, e) => {
  // The read error is otherwise swallowed (the store loads empty). Goes through Sentry's own filter: scrubbed, and dropped when "Crash reports" is off.
  // Loaded only now, not at the top: a top-level Sentry import pulls the native module into every test and tool that loads a store.
  void import('@sentry/react-native').then((Sentry) => Sentry.captureException(e, { tags: { storage: 'unreadable', store: key } })).catch(() => undefined);
}));
