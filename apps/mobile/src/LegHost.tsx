import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { usePathname } from 'expo-router';
import { sayAloud } from '@/features/ride/sayAloud';
import { cacheDay, cacheLeg } from '@/lib/legDirections';
import { AUTO_MS, followingStop, NEAR_M, NEAR_STOP_MS, nextStop, stepArrival, viaPassed, type LegMark, type LegPrompt } from '@/lib/legs';
import { liveShowingNow } from '@/lib/liveShowing';
import { notifier } from '@/lib/notifier';
import { WAKE_KMH } from '@/lib/recordingProfile';
import { whenHydrated } from '@/lib/whenHydrated';
import { legsAside, useGuideTarget } from '@/store/guideTarget';
import { legView, movingBySpeed, ridingNow, riderFix, useLegs } from '@/store/legs';
import { useMotion } from '@/store/motion';
import { useRecorder } from '@/store/recorder';
import { useRides } from '@/store/rides';
import { useTrips } from '@/store/trips';

const NOTE_ID = 'leg-prompt';
const LIVE = '/ride/live';

type Deps = { now: () => number; /** The live ride screen is what the rider sees; else they hear of a question by notification. */ inFront: () => boolean };

const done = (m?: LegMark) => m === 'arrived' || m === 'skipped';
const same = (a: object, b: object) => (Object.keys(b) as (keyof typeof b)[]).every((k) => a[k] === b[k]);

/** The words for a question: what is said aloud, and the notification. Nothing to say while waiting. */
function words(p: LegPrompt, name: string): { say: string; title: string; body: string } | null {
  const s = AUTO_MS / 1000;
  switch (p.kind) {
    case 'offTo': return { say: `Off to ${name}?`, title: p.deadline === null ? `Off to ${name}?` : `Off to ${name} in ${s} s`, body: p.deadline === null ? 'Guidance starts when you ride off. Tap to change' : 'Tap to change' };
    case 'showLine': return { say: `At the start of ${name}. Show the route on the map?`, title: `At the start of ${name}`, body: p.deadline === null ? 'Show the route on the map?' : `The route shows in ${s} s. Tap to change` };
    case 'skip': return { say: `Skip ${name}?`, title: `Skip ${name}?`, body: `Skipping in ${s} s. Tap to keep it` };
    case 'undo': return { say: `Skipped ${name}`, title: `Skipped ${name}`, body: 'Tap to undo' };
    default: return null;
  }
}

/**
 * Watches a ride that has legs: arrivals, riding past, and the questions (lib/legs). Like auto-end it steps on the recorder's fixes and
 * pauses, which arrive with the phone locked; `run` is also for a clock while the app is on screen, never relied on otherwise.
 */
export function watchLegs(d: Deps): { run: () => void; stop: () => void } {
  let stoppedSince: number | null = null;
  /** The rider has had a break while heading nowhere, so riding off is a moment to ask again. */
  let rested = false;
  let cachedFor = '';
  let asked: { key: string; counting: boolean; notified: boolean } | null = null;
  /** The screen is guiding somewhere else (`legsAside`). */
  let aside = false;

  /** One look at the place being ridden to. `paused` and `stopped` are passed in so a resume can first judge the pause that just ended. */
  const arrive = (now: number, paused: boolean, stopped: boolean) => {
    const s = useLegs.getState();
    const { stops, progress, leg } = legView();
    if (!leg || !s.currentId) return;
    const r = stepArrival(s.arrival, {
      now, ...riderFix(), paused, stopped, target: leg.target, next: followingStop(stops, progress, leg.target.id),
      atStart: s.atStart && useRecorder.getState().meters < NEAR_M,
    });
    if (!same(s.arrival, r.state)) useLegs.setState({ arrival: r.state, ...(r.state.seen && s.atStart ? { atStart: false } : {}) });
    const via = r.state.fix ? viaPassed(leg.via, r.state.fix, r.state.fix.acc) : undefined;
    if (via) s.step({ type: 'arrived', stopId: via.id, nextId: null, via: true, riding: ridingNow(now), now });
    if (!r.event) return;
    const id = leg.target.id;
    const after = nextStop(stops, { ...progress, [id]: r.event === 'arrived' ? 'arrived' : 'skipped' })?.target.id ?? null;
    if (r.event === 'passed') s.step({ type: 'passed', stopId: id, nextId: after, now });
    else s.step({ type: 'arrived', stopId: id, nextId: after, line: !!leg.target.line, via: leg.target.via, isTarget: true, riding: ridingNow(now), now });
  };

  /** Drops what points at a place that left the day or was done meanwhile (an edit, a sync, a write lost in a crash). */
  const tidy = () => {
    const s = useLegs.getState();
    const { stops, progress } = legView();
    const gone = (id: string) => !stops.some((x) => x.id === id && x.point);
    const lost = !!s.currentId && (gone(s.currentId) || done(progress[s.currentId]));
    const p = s.prompt;
    // "Undo" and the line question are about a place just done, so being done does not close them.
    const stale = p.kind !== 'idle' && (gone(p.stopId) || ((p.kind === 'waiting' || p.kind === 'offTo') && done(progress[p.stopId])));
    if (lost || stale) useLegs.setState({ ...(lost ? { currentId: null } : {}), ...(stale || lost ? { prompt: { kind: 'idle' } as const } : {}) });
    if (lost || stale || s.restored) { useLegs.setState({ restored: false }); useLegs.getState().offer(); }
    // An imported track that is over (declined, skipped) gives the ride back to the day it replaced.
    const t = useLegs.getState();
    const view = legView();
    if (!t.currentId && !t.lineShown && t.prompt.kind === 'idle' && !nextStop(view.stops, view.progress)) t.backToDay();
  };

  /** Keeps the roads for the day on the phone, asked again when the target changes (what is already kept is not fetched). */
  const cache = () => {
    const { stops, leg } = legView();
    const { pos } = riderFix();
    if (!pos || !leg || cachedFor === leg.target.id) return;
    cachedFor = leg.target.id;
    void cacheDay(stops);
    void cacheLeg(pos, leg.via, leg.target);
  };

  const run = (resumed = false) => {
    const rec = useRecorder.getState();
    if (rec.status !== 'running') return;
    useLegs.getState().bind(rec.startedAt);
    if (!legView().active) return;
    if (legsAside(useGuideTarget.getState()) !== aside) {
      aside = !aside;
      // A rider on the way elsewhere is not riding past anything: what was gathered or counting before the detour is stale after it.
      forget();
      useLegs.getState().hold();
      stoppedSince = null; rested = false; cachedFor = '';
    }
    if (aside) return;
    const now = d.now();
    tidy();
    if (resumed) {
      // Nothing is heard while paused with the phone locked, so the pause is judged as it ends, with how long it lasted.
      arrive(now, true, true);
      useLegs.getState().step({ type: 'movedOff', riding: ridingNow(now), now });
      useLegs.getState().offer();
      stoppedSince = null; rested = false;
      cachedFor = ''; // a road that could not be fetched before the break is tried again
    }
    const { paused } = useRecorder.getState();
    const stopped = paused || (!movingBySpeed(now) && (useMotion.getState().stopped || (!rec.fixPoor && rec.speedKmh < WAKE_KMH)));
    stoppedSince = stopped ? stoppedSince ?? now : null;
    arrive(now, paused, stopped);
    // Before the clock can answer it: a question raised on screen and then left must reach the rider before it skips a place.
    announce(useLegs.getState().prompt);
    const s = useLegs.getState();
    // "Not now" is respected until the rider has had a real break: a red light is not one.
    if (s.prompt.kind !== 'idle' || s.currentId || s.lineShown) rested = false;
    else if (stoppedSince !== null && now - stoppedSince >= NEAR_STOP_MS) rested = true;
    else if (rested && ridingNow(now)) { rested = false; s.offer(); }
    useLegs.getState().step({ type: 'tick', riding: ridingNow(now), now });
    cache();
  };

  /** Takes the question's notification away. */
  function forget() {
    if (asked?.notified) void notifier.dismiss?.(NOTE_ID).catch(() => undefined);
    asked = null;
  }

  function announce(p: LegPrompt) {
    if (aside) return;
    const name = p.kind === 'idle' ? undefined : legView().stops.find((x) => x.id === p.stopId)?.name;
    const w = name ? words(p, name) : null;
    if (!w || p.kind === 'idle') { forget(); return; }
    const key = `${p.kind}:${p.stopId}`;
    const counting = 'deadline' in p && p.deadline !== null;
    const fresh = asked?.key !== key;
    const notify = !d.inFront();
    const unseen = notify && !asked?.notified;
    // Told again once when the countdown starts, not each time slow traffic holds and restarts it.
    if (!fresh && !unseen && (asked!.counting || !counting)) return;
    if (fresh) sayAloud(w.say);
    asked = { key, counting: counting || (!fresh && asked!.counting), notified: notify || (!fresh && asked!.notified) };
    if (notify) void notifier.notifyNow({ id: NOTE_ID, fireAt: d.now(), title: w.title, body: w.body, route: LIVE }).catch(() => undefined);
  }

  const unsubLegs = useLegs.subscribe((s, prev) => { if (s.prompt !== prev.prompt) announce(s.prompt); });
  const unsubRide = useRecorder.subscribe((s, prev) => {
    if (s.status !== 'running') {
      // Only a ride ending clears: at launch the recorder is idle before an unfinished ride is taken up again.
      if (prev.status === 'running') { useLegs.getState().clear(); stoppedSince = null; rested = false; cachedFor = ''; }
      return;
    }
    const resumed = prev.status === 'running' && prev.paused && !s.paused;
    if (resumed || s.status !== prev.status || s.paused !== prev.paused || s.lastFixAt !== prev.lastFixAt || s.points !== prev.points) run(resumed);
  });
  const unsubMotion = useMotion.subscribe((s, prev) => { if (s.stopped !== prev.stopped) run(); });
  const unsubGuide = useGuideTarget.subscribe((s, prev) => { if (legsAside(s) !== legsAside(prev)) run(); });
  run();
  return { run: () => run(), stop: () => { unsubLegs(); unsubRide(); unsubMotion(); unsubGuide(); } };
}

/** Rides a trip day as legs. Mounted once at the root; the live screen shows the question (`useLegs`). */
export function LegHost() {
  const path = usePathname();
  const at = useRef(path);
  useEffect(() => { at.current = path; }, [path]);
  useEffect(() => {
    let watch: ReturnType<typeof watchLegs> | undefined;
    const onScreen = () => AppState.currentState === 'active';
    // The saved legs, trips and rides first: progress read from an empty ride list would send the rider back to places already reached.
    const cancel = whenHydrated([useLegs, useTrips, useRides], () => { watch = watchLegs({ now: Date.now, inFront: () => liveShowingNow(at.current) }); });
    const clock = setInterval(() => { if (onScreen()) watch?.run(); }, 1000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') watch?.run(); });
    return () => { cancel(); clearInterval(clock); sub.remove(); watch?.stop(); };
  }, []);
  return null;
}
