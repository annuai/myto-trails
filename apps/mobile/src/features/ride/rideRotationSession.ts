/**
 * One stay on the live ride screen: when to hold the screen's orientation, when to let Android have it, and when to listen to the
 * accelerometer. Kept apart from the phone's APIs (`useRideRotation`) so the order of late answers can be tested.
 */
import { initialRotation, stepRotation, type Side, type Vector } from '@/lib/rideOrientation';

/** What the session needs of the phone. Each `on…` and `samples` returns its own unsubscribe. */
export type RotationPhone = {
  appActive: () => boolean;
  onAppActive: (listener: (active: boolean) => void) => () => void;
  /** Whether the phone's own auto-rotate setting is on. */
  autoRotate: () => boolean;
  onAutoRotate: (listener: (on: boolean) => void) => () => void;
  /** The way up the screen is drawn now. */
  side: () => Promise<Side>;
  lock: (side: Side) => Promise<void>;
  unlock: () => Promise<void>;
  samples: (listener: (sample: Vector & { t: number }) => void) => () => void;
};

// Android refuses these only when there is no activity to turn (the app is closing); the screen is then no one's to hold.
const quiet = (p: Promise<void>) => void p.catch(() => undefined);

/** Starts holding the orientation; returns the function that gives it back. `moving` is read at every sample. */
export function startRideRotation(phone: RotationPhone, moving: () => boolean): () => void {
  /** Counts restarts, so an answer asked for before the latest one is ignored. */
  let turn = 0;
  let stopSamples: (() => void) | undefined;
  const pause = () => { turn++; stopSamples?.(); stopSamples = undefined; };
  const begin = (auto: boolean) => {
    pause();
    if (!phone.appActive()) return;
    // Auto-rotate off is the rider's own lock: Android follows it once the app asks for nothing.
    if (!auto) { quiet(phone.unlock()); return; }
    const mine = turn;
    phone.side().then((side) => {
      // The screen may have been left meanwhile: a lock now would hold every other screen of the app.
      if (mine !== turn) return;
      let state = initialRotation(side);
      quiet(phone.lock(side));
      stopSamples = phone.samples((s) => {
        const next = stepRotation(state, { ...s, moving: moving(), autoRotate: true });
        const changed = next.side !== state.side;
        state = next.state;
        if (changed) quiet(phone.lock(next.side));
      });
    }).catch(() => undefined); // the screen's way up could not be read: leave Android in charge rather than guess and turn it
  };
  // Subscribed before the first read, so a switch flicked in between is not missed.
  const offAuto = phone.onAutoRotate(begin);
  const offApp = phone.onAppActive((active) => { if (active) begin(phone.autoRotate()); else pause(); });
  begin(phone.autoRotate());
  return () => { pause(); offAuto(); offApp(); quiet(phone.unlock()); };
}
