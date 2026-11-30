import { DestinationSheet } from '@/features/group/DestinationSheet';
import { uid } from '@/lib/id';
import { patchStop } from '@/lib/tripDayView';
import { addStop } from '@/lib/tripStops';
import { useTypingUnlock } from '@/lib/useCanType';
import type { Trip } from '@/store/trips';
import { PlaceSheet } from './PlaceSheet';
import { TrailPickerSheet } from './TrailPickerSheet';
import { editStops, type DayEditor } from './useDayEditor';

/** The sheets over a day's places: adding one, choosing a trail, one place's settings, and finding a named place on the map. */
export function TripDaySheets({ trip, index, editor }: { trip: Trip; index: number | null; editor: DayEditor }) {
  const day = index === null ? undefined : trip.days?.[index];
  const action = day ? editor.action : undefined;
  const stops = day?.stops ?? [];
  const chosen = action?.type === 'place' || action?.type === 'find' ? stops.find((s) => s.id === action.id) : undefined;
  const finding = action?.type === 'find' ? chosen : undefined;
  // Search and the map open around the last place on the day: the next one is usually near it.
  const near = [...stops].reverse().find((s) => s.point)?.point;
  const canType = useTypingUnlock(action?.type === 'add' || !!finding);
  return (
    <>
      <DestinationSheet open={action?.type === 'add'} title="Add a place" setLabel="Add this spot" near={near} canType={canType} onClose={editor.close}
        onSet={(point, name, detail) => { if (day) editStops(trip.id, day.id, (now) => addStop(now, { id: uid(), name: (name ?? 'Pinned place').slice(0, 60), kind: 'other', point, ...(detail ? { detail } : {}) })); }} />
      {/* The rider's own name for it stays: finding it only says where it is. */}
      <DestinationSheet open={!!finding} title="Find on map" setLabel="Use this spot" hint={finding ? `Where is “${finding.name}”?` : undefined} query={finding?.name} near={near} canType={canType} onClose={editor.close}
        onSet={(point, _name, detail) => { if (day && finding) editStops(trip.id, day.id, (now) => patchStop(now, finding.id, { point, ...(detail ? { detail } : {}) })); }} />
      <TrailPickerSheet open={action?.type === 'trail'} onClose={editor.close} onPick={editor.addTrail} />
      <PlaceSheet tripId={trip.id} dayId={day?.id ?? ''} stops={stops} stop={action?.type === 'place' ? chosen : undefined} editor={editor} onClose={editor.close} />
    </>
  );
}
