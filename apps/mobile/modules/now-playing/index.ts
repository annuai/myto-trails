import { requireOptionalNativeModule } from 'expo';

export type NowPlayingEvent = { active: boolean; title?: string; artist?: string | null; album?: string | null; /** A small cover as a data: address. */ art?: string | null; playing?: boolean };

type Native = {
  /** Whether the rider has allowed notification access, which Android needs before it shows other apps' media. */
  hasAccess(): boolean;
  openAccessSettings(): void;
  /** Starts watching and returns what is playing now; `onChange` follows. Nothing runs until this is called. */
  start(): NowPlayingEvent;
  stop(): void;
  command(name: 'play' | 'pause' | 'next' | 'previous'): void;
  addListener(event: 'onChange', listener: (e: NowPlayingEvent) => void): { remove(): void };
};

/** Android only; missing on iPhone (it cannot read other apps' media), in Expo Go, on the web, in tests and in builds made before this module. */
export const NowPlayingNative = requireOptionalNativeModule<Native>('NowPlaying');
