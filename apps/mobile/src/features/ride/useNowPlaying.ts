import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { NowPlayingNative } from '../../../modules/now-playing';
import { readTrack, type Track } from '@/lib/nowPlaying';

export type NowPlayingStatus = 'needs-access' | 'idle' | 'ready';

/** Whether this phone can show what is playing: Android with the module in the build. iPhone cannot read other apps' media. */
export const canShowMedia = Platform.OS === 'android' && !!NowPlayingNative;

/**
 * What the phone is playing and the controls for it. Watches only while `open` (the panel is showing), so nothing runs, and no battery goes,
 * while it is closed. Android asks the rider to allow notification access once; coming back from that setting is picked up.
 */
export function useNowPlaying(open: boolean) {
  const [status, setStatus] = useState<NowPlayingStatus>('idle');
  const [track, setTrack] = useState<Track>();
  useEffect(() => {
    const native = NowPlayingNative;
    if (!native || !open) return;
    let sub: { remove(): void } | undefined;
    const show = (t: Track | undefined) => { setTrack(t); setStatus(t ? 'ready' : 'idle'); };
    const begin = () => {
      if (!native.hasAccess()) { setStatus('needs-access'); return; }
      show(readTrack(native.start()));
      sub = native.addListener('onChange', (e) => show(readTrack(e)));
    };
    begin();
    // The rider comes back from Settings having allowed it.
    const app = AppState.addEventListener('change', (s) => { if (s === 'active' && !sub) begin(); });
    return () => { sub?.remove(); app.remove(); native.stop(); };
  }, [open]);
  return {
    status, track,
    command: (name: 'play' | 'pause' | 'next' | 'previous') => NowPlayingNative?.command(name),
    allow: () => NowPlayingNative?.openAccessSettings(),
  };
}
