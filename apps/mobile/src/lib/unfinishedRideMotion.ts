import * as Location from 'expo-location';
import { useLocation } from '@/store/location';
import { useMotion } from '@/store/motion';
import { useRecorder } from '@/store/recorder';
import { startShakeSensor } from './shakeSensor';
import { recentActivity, startActivity } from './osActivity';
import type { OsReading } from './motionFusion';

/** How far back the phone's activity history is read to learn how long it has been doing what it is doing. */
const HISTORY_MS = 600_000;

/** Tells the detector since when the latest activity has held, so a phone that has long been still need not prove it again. */
function feedHistory(history: OsReading[]) {
  const last = history[history.length - 1];
  const live = useMotion.getState().fusion.os;
  // A live reading that says otherwise is newer than the history.
  if (!last || (live && live.activity !== last.activity)) return;
  let first = history.length - 1;
  while (first > 0 && history[first - 1]!.activity === last.activity) first--;
  useMotion.getState().feedOs({ ...last, t: Date.now(), since: history[first]!.t });
}

/** The same GPS, shaking and clock a recording ride feeds the detector with, without recording anything. Returns a stop function. */
function watchStandstill(): () => void {
  let done = false;
  let release: (() => void) | undefined;
  // Only a permission already given is used: opening the app on an unfinished ride must not raise a location prompt.
  void Location.getForegroundPermissionsAsync().then((p) => { if (!done && p.status === 'granted') release = useLocation.getState().acquire(); }).catch(() => undefined);
  const unsub = useLocation.subscribe((s, prev) => { const f = s.fix; if (f && f !== prev.fix) useMotion.getState().feed({ t: f.t, lat: f.lat, lng: f.lng, speed: f.speed, acc: f.accuracy }); });
  const tick = setInterval(() => useMotion.getState().refresh(Date.now()), 1000);
  const stopShake = startShakeSensor((t, vib, stepHz) => useMotion.getState().feedShake(t, vib, stepHz), (t) => useMotion.getState().feedSteps(t));
  const stopActivity = startActivity((r) => useMotion.getState().feedOs(r));
  void recentActivity(HISTORY_MS).then((history) => { if (!done) feedHistory(history); });
  return () => { done = true; unsub(); clearInterval(tick); stopShake(); stopActivity(); release?.(); useMotion.getState().reset(); };
}

/**
 * Runs motion detection while an unfinished ride waits to be saved, resumed or discarded. The typing gate asks for a stop then, and
 * the detector was fed only while recording, so it could never unlock. Mounted once (RecorderHost); returns a stop function.
 */
export function watchUnfinishedRide(): () => void {
  let stop: (() => void) | undefined;
  const sync = () => {
    const s = useRecorder.getState();
    const wanted = s.status !== 'running' && s.recoverable !== null;
    if (wanted && !stop) stop = watchStandstill();
    if (!wanted && stop) { stop(); stop = undefined; }
  };
  const unsub = useRecorder.subscribe(sync);
  sync();
  return () => { unsub(); stop?.(); stop = undefined; };
}
