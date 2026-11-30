import { formatDate } from '@/lib/dates';
import { dayDate } from '@/lib/tripPlan';
import type { Trip } from '@/store/trips';
import { Sheet } from '@/ui/Sheet';
import { TripDayFields } from './TripDayFields';
import { TripDaySheets } from './TripDaySheets';
import { useDayEditor } from './useDayEditor';

/** One day of a longer trip, in a sheet: its places and note. A one-day trip shows the same fields on its own page instead. */
export function TripDaySheet({ trip, index, onClose }: { trip: Trip; index: number | null; onClose: () => void }) {
  const day = index === null ? undefined : trip.days?.[index];
  const editor = useDayEditor(trip.id, day?.id);
  return (
    <>
      <Sheet open={!!day} title={day && trip.startDate ? `Day ${index! + 1} · ${formatDate(dayDate(trip.startDate, index!))}` : 'Day'} scrollEnabled={!editor.dragging} onClose={() => { editor.close(); onClose(); }}>
        {day ? <TripDayFields trip={trip} index={index!} single={false} editor={editor} /> : null}
      </Sheet>
      {/* Open over the day's sheet, and leave it as it was when they close. */}
      <TripDaySheets trip={trip} index={index} editor={editor} />
    </>
  );
}
