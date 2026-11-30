import { useEffect } from 'react';
import { AppState } from 'react-native';
import { whenHydrated } from '@/lib/whenHydrated';
import { isApplying } from '@/lib/sync/applying';
import { boundStores, syncBindings, watchSynced } from '@/lib/sync/bindings';
import { runMediaNow } from '@/lib/sync/media/mediaNow';
import { registerSyncV2, scanNow, syncNow, syncStores } from '@/lib/sync/syncNow';
import { useAuth } from '@/store/auth';
import { useSync } from '@/store/sync';
import { readKey } from '@/store/syncKey';

// At load, not in the effect: a sync screen may start a round before the effect has run.
registerSyncV2({ bindings: syncBindings, stores: [...boundStores, useAuth], readKey, media: () => void runMediaNow() });

const EDIT_QUIET_MS = 10_000;
const EVERY_MS = 5 * 60_000;

/**
 * Keeps a rider's phones in step when sync is on: on start, when the app comes back, every five minutes, and a few seconds after
 * an edit (so "waiting to sync" is right at once and a finished ride is on its way before the phone is put away).
 */
export function SyncHost() {
  useEffect(() => {
    let stop = () => {};
    // Nothing runs before every store has been read from the phone: a ride list that has not loaded yet looks like deleted rides.
    const cancelWait = whenHydrated([...syncStores, ...boundStores], () => { stop = start(); });
    return () => { cancelWait(); stop(); };
  }, []);
  return null;
}

function start(): () => void {
    void syncNow();
    const timer = setInterval(() => void syncNow(), EVERY_MS);
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') void syncNow(); });
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const edited = () => {
      // Sync's own writes (a pulled page) are not edits: scanning after each one is what made a pull take minutes.
      if (isApplying() || !useSync.getState().enabled) return;
      scanNow();
      clearTimeout(quiet);
      quiet = setTimeout(() => void syncNow(), EDIT_QUIET_MS);
    };
    const unsubs = [watchSynced(edited), useAuth.subscribe((s, p) => { if (s.token && !p.token) void syncNow(); })];
    return () => { clearInterval(timer); clearTimeout(quiet); app.remove(); unsubs.forEach((u) => u()); };
}
