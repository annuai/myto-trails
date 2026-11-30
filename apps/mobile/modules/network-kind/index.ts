import { requireOptionalNativeModule } from 'expo';

type Native = {
  /** `wifi`: Wi-Fi or cable that the system does not call metered; `other`: connected some other way; `none`: no connection. */
  current(): Promise<'wifi' | 'other' | 'none'>;
};

/** Missing in Expo Go, on the web, in tests and in builds made before this module. */
export const NetworkKindNative = requireOptionalNativeModule<Native>('NetworkKind');
