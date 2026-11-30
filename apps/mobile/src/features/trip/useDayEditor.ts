// The state behind editing one day's places: which sheet is open, and the work that finishes later (a trail's start, a GPX file).

import { useState } from 'react';
import { api } from '@/api/client';
import { headline } from '@/api/status';
import type { TrailDetail, TrailSummary } from '@/api/types';
import { tripHasRoomFor } from '@/lib/gpxStop';
import { uid } from '@/lib/id';
import { findTrailStart } from '@/lib/trailPlace';
import { patchStop } from '@/lib/tripDayView';
import { offlineTrailPoint } from '@/lib/tripMigrate.run';
import { addStop, trailStop, type TripStop } from '@/lib/tripStops';
import { useTrips } from '@/store/trips';
import { pickGpxStop } from './pickGpx';

/** The sheet open over a day. */
export type DayAction = { type: 'add' } | { type: 'trail' } | { type: 'place'; id: string } | { type: 'find'; id: string };

const NO_ROOM = 'This file does not fit in the trip. Remove another GPX track from this trip first.';

/** A day as the store has it now: work that finishes later must not write back the list it started with. */
const dayNow = (tripId: string, dayId: string) => useTrips.getState().trips.find((t) => t.id === tripId)?.days?.find((d) => d.id === dayId);

/** Changes a day's places, from what they are at this moment. */
export function editStops(tripId: string, dayId: string, change: (stops: TripStop[]) => TripStop[]) {
  const day = dayNow(tripId, dayId);
  if (day) useTrips.getState().setDay(tripId, dayId, { stops: change(day.stops ?? []) });
}

/** One day's editor, shared by its fields (`TripDayFields`) and the sheets over them (`TripDaySheets`). */
export function useDayEditor(tripId: string | undefined, dayId: string | undefined) {
  const [action, setAction] = useState<DayAction>();
  const [dragging, setDragging] = useState(false);
  const [finding, setFinding] = useState<string[]>([]);
  // Kept with its day, so a message about one day never shows on the next one opened.
  const [note, setNote] = useState<{ dayId: string; text: string }>();

  const getTrailStart = async (stopId: string, slug: string) => {
    if (!tripId || !dayId) return;
    setNote(undefined);
    setFinding((f) => [...f, stopId]);
    const found = await findTrailStart(slug, offlineTrailPoint, (s) => api<TrailDetail>(`/trails/${s}`));
    setFinding((f) => f.filter((x) => x !== stopId));
    if (found.point) editStops(tripId, dayId, (stops) => patchStop(stops, stopId, { point: found.point }));
    else setNote({ dayId, text: found.why });
  };

  /** The trail goes on the day at once; its start follows, so a slow or missing connection never loses the choice. */
  const addTrail = (t: TrailSummary) => {
    if (!tripId || !dayId) return;
    const h = headline(t), id = uid();
    editStops(tripId, dayId, (stops) => addStop(stops, trailStop({ slug: t.slug, name: t.name, status: h.status, statusLabel: h.label }, undefined, id)));
    void getTrailStart(id, t.slug);
  };

  const importGpx = async () => {
    if (!tripId || !dayId) return;
    setNote(undefined);
    try {
      const stop = await pickGpxStop();
      if (!stop) return;
      const trip = useTrips.getState().trips.find((t) => t.id === tripId);
      if (!trip) return;
      if (!tripHasRoomFor(trip, dayId, stop)) return setNote({ dayId, text: NO_ROOM });
      editStops(tripId, dayId, (stops) => addStop(stops, stop));
    } catch (e) { setNote({ dayId, text: e instanceof Error ? e.message : 'That file could not be read.' }); }
  };

  return {
    action, close: () => setAction(undefined),
    // A new sheet starts without the message of an earlier attempt.
    open: (next: DayAction) => { setNote(undefined); setAction(next); },
    dragging, setDragging,
    finding, note: note && note.dayId === dayId ? note.text : undefined,
    addTrail, getTrailStart, importGpx,
  };
}
export type DayEditor = ReturnType<typeof useDayEditor>;
