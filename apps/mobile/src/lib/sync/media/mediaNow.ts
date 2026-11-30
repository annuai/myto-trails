// Runs the media queue on the phone: one run at a time, beside the record rounds, and stopped the moment a switch goes off.

import { Platform } from 'react-native';
import { syncV2Api } from '@/api/syncV2';
import { deriveSyncKeys } from '@/lib/syncCrypto';
import { useAuth } from '@/store/auth';
import { useMediaQueue } from '@/store/mediaQueue';
import { syncGeneration, useSync } from '@/store/sync';
import { readKey } from '@/store/syncKey';
import { syncBindings } from '../bindings';
import { SyncLimited } from '../runSyncV2';
import { syncRecords } from '../syncNow';
import { mediaDevice } from './mediaDevice';
import { network } from './network';
import { runMedia } from './runMedia';

let running: AbortController | null = null;

useMediaQueue.subscribe((s, prev) => {
  if (prev.enabled && !s.enabled) {
    running?.abort();
    if (Platform.OS !== 'web') mediaDevice.clearAll();
  } else if (!prev.wifiOnly && s.wifiOnly) running?.abort();
});
useSync.subscribe((s, prev) => { if (prev.enabled && !s.enabled) running?.abort(); });
useAuth.subscribe((s, prev) => { if (s.token !== prev.token) running?.abort(); });

/** Sends and fetches what is waiting. Does nothing when photo sync is off here, or a run is under way. Never throws. */
export async function runMediaNow(): Promise<void> {
  // The web test build has no files to send.
  if (Platform.OS === 'web' || running || !useMediaQueue.persist.hasHydrated() || !useMediaQueue.getState().enabled) return;
  const token = useAuth.getState().token;
  if (!token) return;
  const ctl = (running = new AbortController());
  try {
    const key = await readKey();
    const { v2, migration, enabled } = useSync.getState();
    // Files wait for the move, except at `retire`: every record is up by then, and that step can stay for good (a lost route).
    if (!enabled || (migration && migration.step !== 'retire') || !v2 || !key || key.userId !== v2.userId || key.keyId !== v2.keyId) return;
    const generation = syncGeneration();
    const get = () => {
      const state = useSync.getState().v2;
      if (!state || syncGeneration() !== generation || useAuth.getState().token !== token) { ctl.abort(); throw new Error('stopped'); }
      return state;
    };
    await runMedia({
      api: syncV2Api(token), bindings: syncBindings, keys: deriveSyncKeys(key), device: mediaDevice, network, signal: ctl.signal, now: Date.now,
      queue: { get: useMediaQueue.getState, set: (patch) => useMediaQueue.setState(patch) },
      v2: { get, set: (state) => { get(); useSync.setState({ v2: state }); } },
      syncRecords,
    });
  } catch (e) {
    // No signal and the like are tried again on the next round; only a limit is worth words.
    if (!ctl.signal.aborted && e instanceof SyncLimited) useMediaQueue.setState({ notice: e.message });
  } finally {
    running = null;
    // A staged copy written while the switch went off.
    if (!useMediaQueue.getState().enabled) mediaDevice.clearAll();
  }
}
