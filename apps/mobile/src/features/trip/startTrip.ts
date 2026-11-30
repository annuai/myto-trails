import { api } from '@/api/client';
import type { TrailDetail } from '@/api/types';
import { todayISO } from '@/lib/dates';
import type { LatLng } from '@/lib/geo';
import { uid } from '@/lib/id';
import { cacheDay } from '@/lib/legDirections';
import { NEAR_M, nextStop } from '@/lib/legs';
import { findTrailStart } from '@/lib/trailPlace';
import { offlineTrailPoint } from '@/lib/tripMigrate.run';
import { dayIndexOn, dayTrail, type DayTrail } from '@/lib/tripPlan';
import { trailStop, type TripStop } from '@/lib/tripStops';
import { legView, useLegs } from '@/store/legs';
import { useRecorder } from '@/store/recorder';
import { useRideDraft } from '@/store/rideDraft';
import { useTrailStore } from '@/store/trails';
import { useTrips } from '@/store/trips';

type Router = { push: (href: never) => void };

/**
 * Points the next ride at today's day of the trip: its published trail becomes the planned trail (its line, its access status and its
 * offline pack check). A day with no trail leaves the planned trail as it was.
 */
export function chooseDayRoute(tripId: string, date: string = todayISO()) {
  const trip = useTrips.getState().trips.find((t) => t.id === tripId);
  const i = trip ? dayIndexOn(trip, date) : null;
  const trail = trip && i !== null ? dayTrail(trip.days?.[i]) : undefined;
  if (trail) useTrailStore.setState({ nextTrip: { ...trail, iso: date } });
}

const loadTrail = (slug: string) => api<TrailDetail>(`/trails/${slug}`);

/** Whether a late answer may still change where the ride is heading: nothing recorded yet, or the bike has hardly left. */
const barelyMoved = () => { const r = useRecorder.getState(); return r.status !== 'running' || r.meters < NEAR_M; };

const dayStops = (tripId: string, dayId: string) => useTrips.getState().trips.find((t) => t.id === tripId)?.days?.find((d) => d.id === dayId)?.stops;
const unplaced = (stops: TripStop[]) => stops.flatMap((s) => (!s.point && s.line?.kind === 'trail' ? [{ id: s.id, slug: s.line.slug }] : []));

/** Writes a trail's start onto its place, unless the day changed meanwhile or it has one by now. */
function placeTrail(tripId: string, dayId: string, stopId: string, point: LatLng): boolean {
  const stops = dayStops(tripId, dayId);
  if (!stops?.some((s) => s.id === stopId && !s.point)) return false;
  useTrips.getState().setDay(tripId, dayId, { stops: stops.map((s) => (s.id === stopId ? { ...s, point: { lat: point.lat, lng: point.lng } } : s)) });
  return true;
}

/** A trail's start that arrived after Start: it joins the legs, and leads them if the ride has hardly begun. */
function trailPlaced(tripId: string, dayId: string, stopId: string, slug: string) {
  const stops = dayStops(tripId, dayId) ?? [];
  void cacheDay(stops);
  if (!barelyMoved()) return;
  const { plan, currentId, prompt, held, start, pick } = useLegs.getState();
  if (!plan) {
    // The day had no other place on the map. The planned trail still being this one means nothing else was chosen since.
    if (useTrailStore.getState().nextTrip?.slug === slug) start({ tripId, dayId });
    return;
  }
  // A question about a line or a skip is left to be answered, and "Stop guiding" is respected.
  if (!('tripId' in plan) || plan.dayId !== dayId || held || currentId === stopId || !['idle', 'waiting', 'offTo'].includes(prompt.kind)) return;
  if (nextStop(stops, legView().progress)?.target.id === stopId) pick(stopId);
}

/**
 * Rides today's day as legs, place by place, and keeps its roads while there is likely a signal. Only from Start (never from Navigate,
 * which records nothing): a day with no place on the map has no legs.
 */
function rideDayLegs(tripId: string, date: string = todayISO()) {
  const trip = useTrips.getState().trips.find((t) => t.id === tripId);
  const i = trip ? dayIndexOn(trip, date) : null;
  const dayId = trip && i !== null ? trip.days?.[i]?.id : undefined;
  if (!dayId) { useLegs.getState().clear(); return; }
  // Legs step over a place with no point, so a trail still lacking its start is given one: from the phone now, else asked for.
  for (const t of unplaced(dayStops(tripId, dayId) ?? [])) {
    const point = offlineTrailPoint(t.slug);
    if (point) placeTrail(tripId, dayId, t.id, point);
  }
  const stops = dayStops(tripId, dayId) ?? [];
  if (stops.some((s) => s.point)) { useLegs.getState().start({ tripId, dayId }); void cacheDay(stops); }
  else useLegs.getState().clear();
  for (const t of unplaced(stops)) {
    void findTrailStart(t.slug, offlineTrailPoint, loadTrail).then((found) => {
      if (found.point && placeTrail(tripId, dayId, t.id, found.point)) trailPlaced(tripId, dayId, t.id, t.slug);
    });
  }
}

/** Opens the Ride screen and starts recording at once: the rider chose to start, so there is no second Start to press. */
export function recordNow(router: Router) {
  router.push({ pathname: '/ride', params: { autostart: '1' } } as never);
}

/** The Start trip button: the trip begins, today's trail is chosen, and recording starts. */
export function startTrip(tripId: string, router: Router) {
  useTrips.getState().start(tripId);
  chooseDayRoute(tripId);
  rideDayLegs(tripId);
  recordNow(router);
}

/** A later day of a trip under way: choose that day's trail and record. */
export function startTodaysRide(tripId: string, router: Router) {
  chooseDayRoute(tripId);
  rideDayLegs(tripId);
  recordNow(router);
}

/**
 * A trail ridden on its own, with no trip: one place at its start, so the ride asks to show the route there, as on a trip day. When the
 * start is not on the phone it is looked up; until it is known (or without a signal) the ride screen follows the planned trail as it did.
 */
export function rideLoneTrail(trail: DayTrail, point?: LatLng) {
  const plan = useLegs.getState().plan;
  // Pressed again on the trail already being ridden: starting afresh would forget that its start was reached.
  if (useRecorder.getState().status === 'running' && plan && 'adhoc' in plan && plan.adhoc[0]?.line?.kind === 'trail' && plan.adhoc[0].line.slug === trail.slug) return;
  // A fresh id each time: progress is read from every saved ride, so a reused one would count the start as already reached.
  const go = (start: LatLng) => useLegs.getState().start({ adhoc: [trailStop(trail, start, uid())] });
  const known = point ?? offlineTrailPoint(trail.slug);
  if (known) return go(known);
  useLegs.getState().clear();
  void findTrailStart(trail.slug, offlineTrailPoint, loadTrail).then((found) => {
    // Late answers must not take over from whatever the rider chose meanwhile, nor bind to a ride well under way: the start would be
    // judged from the middle of it. The planned trail is followed as it was.
    if (found.point && barelyMoved() && !useLegs.getState().plan && useTrailStore.getState().nextTrip?.slug === trail.slug) go(found.point);
  });
}

/**
 * Follows an imported GPX track for one ride; it is never saved. Before recording it waits on the ride page (a plan chosen long before
 * Start is dropped as stale); on a ride already recording it takes over at once.
 */
export function chooseTrack(track: TripStop) {
  // The planned trail would otherwise be linked to this ride when it is saved.
  useTrailStore.getState().cancelPlan();
  if (useRecorder.getState().status === 'running') {
    const { plan, start } = useLegs.getState();
    const back = !plan ? undefined : 'tripId' in plan ? plan : plan.back;
    return start({ adhoc: [track], ...(back ? { back } : {}) });
  }
  useRideDraft.getState().setTrack(track);
  useRideDraft.getState().setPicked('track');
}

/** Drops the route being followed or about to be. A trip day keeps its places and moves on to the next. */
export function stopFollowing() {
  useTrailStore.getState().cancelPlan();
  useRideDraft.getState().setTrack(undefined);
  if (useRecorder.getState().status !== 'running') return;
  const { plan, clear, lineDone, backToDay } = useLegs.getState();
  if (plan && 'adhoc' in plan) { if (!backToDay()) clear(); }
  else lineDone();
}
