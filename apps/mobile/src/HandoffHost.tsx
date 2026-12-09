import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { confirmHandoffs, waitingHandoffs } from '@/api/handoff';
import { deviceLabel } from '@/lib/deviceLabel';
import { applyHandoff, latestHandoff, pollDelayMs } from '@/lib/handoff';
import { buzz } from '@/lib/haptics';
import { useAuth } from '@/store/auth';
import { useOtherPhones } from '@/store/otherPhones';
import { useNavigateChoice } from '@/store/navigateChoice';
import { useRecentPlaces } from '@/store/recentPlaces';
import { useRecorder } from '@/store/recorder';
import { useRideDraft } from '@/store/rideDraft';
import { useSync } from '@/store/sync';

/** Ids already opened on this phone, so a confirm that did not reach the server never opens the same place twice. */
const opened = new Set<string>();

/**
 * Receives places sent from the rider's other phones. While the app is in front and signed in it asks what is waiting, at once and then every
 * HANDOFF_POLL_MS (no push: it needs a paid Apple account), opens the newest on the ride page, and confirms what it showed. Asking is also how
 * this phone becomes a target for the others. Mounted once at the root.
 */
export function HandoffHost() {
  const router = useRouter();
  const token = useAuth((s) => s.token);
  useEffect(() => {
    if (!token) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let empty = 0;
    const ctl = new AbortController();
    const device = () => ({ deviceId: useSync.getState().deviceId, label: deviceLabel() });
    const check = async () => {
      try {
        const { items, others } = await waitingHandoffs(token, device(), ctl.signal);
        useOtherPhones.getState().set(others ?? 0);
        const fresh = items.filter((i) => !opened.has(i.id));
        const newest = latestHandoff(fresh);
        empty = items.length ? 0 : empty + 1;
        if (live && newest) {
          fresh.forEach((i) => opened.add(i.id));
          buzz.confirm();
          useRecentPlaces.getState().add({ name: newest.name, lat: newest.lat, lng: newest.lng, from: 'handoff' });
          applyHandoff(newest, {
            recording: useRecorder.getState().status === 'running',
            ask: useNavigateChoice.getState().ask,
            openRide: (place) => {
              const draft = useRideDraft.getState();
              // As if picked on the ride page itself: a place, not a Get lost pick.
              draft.setLost(undefined); draft.setDest(place); draft.setPicked('place');
              router.push('/ride');
            },
          });
        }
        if (items.length) await confirmHandoffs(token, device(), items.map((i) => i.id)).catch(() => undefined);
      } catch { empty += 1; /* offline or the server is busy: asked again, a little later each time */ }
    };
    // One ask at a time, the next scheduled after the last answered (never a timer stacking up behind a slow network), spacing growing while nothing comes.
    // `round` ends a loop that was stopped while its ask was still out, so going to the background and back never leaves two loops running.
    let round = 0;
    const loop = async (mine: number) => { await check(); if (live && mine === round) timer = setTimeout(() => void loop(mine), pollDelayMs(empty)); };
    const stop = () => { round += 1; clearTimeout(timer); timer = undefined; };
    const start = () => { stop(); empty = 0; void loop(round); };
    if (AppState.currentState === 'active') start();
    // Only in the front: a phone in a pocket or with the screen off asks nothing, which is most of the battery saved.
    const sub = AppState.addEventListener('change', (s) => { stop(); if (s === 'active') start(); });
    return () => { live = false; ctl.abort(); stop(); sub.remove(); useOtherPhones.getState().set(0); };
  }, [token, router]);
  return null;
}
