import { useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { NowPlayingNative } from '../../../modules/now-playing';
import { readTrack, type Track } from '@/lib/nowPlaying';
import { musicApp, startMode } from '@/lib/musicApps';
import { useMusicApp } from '@/store/musicApp';

export type NowPlayingStatus = 'needs-access' | 'idle' | 'ready' | 'controls';
export type MediaCommand = 'play' | 'pause' | 'toggle' | 'next' | 'previous';

/** Whether this phone can show the media panel: the module is in the build. */
export const canShowMedia = !!NowPlayingNative;
/** iPhone cannot read other apps' media, so its panel is the three buttons alone, with no title or cover. */
export const controlsOnly = Platform.OS === 'ios';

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
    if (controlsOnly) return;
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
    // iPhone has nothing to watch, so its panel is always the buttons.
    status: controlsOnly ? ('controls' as NowPlayingStatus) : status, track,
    command: (name: MediaCommand) => NowPlayingNative?.command(name),
    /** Starts the music app chosen in settings: in the background where the phone allows it, else by opening it. */
    startDefault: () => {
      const app = musicApp(useMusicApp.getState().app);
      if (!app) return;
      const os = Platform.OS === 'ios' ? 'ios' : 'android';
      const started = startMode(os, app.id) === 'background' && NowPlayingNative?.startApp(app.pkg);
      // Not installed (Android) or not startable from here (iPhone): open it, which also tells the rider what is missing.
      if (!started) void Linking.openURL(app.url).catch(() => undefined);
    },
    allow: () => NowPlayingNative?.openAccessSettings(),
  };
}
