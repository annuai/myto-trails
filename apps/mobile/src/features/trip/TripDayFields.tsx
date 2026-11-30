import { View } from 'react-native';
import { FileUp, Map as MapIcon, Plus } from 'lucide-react-native';
import { needsSpot, needsTrailStart, placeDetail } from '@/lib/tripDayView';
import { moveStopTo, type TripStop } from '@/lib/tripStops';
import { useTrips, type Trip } from '@/store/trips';
import { space } from '@/theme/tokens';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { StatusChip } from '@/ui/Chip';
import { Field } from '@/ui/Field';
import { ListCard, Row } from '@/ui/ListCard';
import { SortableList } from '@/ui/SortableList';
import { Text } from '@/ui/Text';
import { TextButton } from '@/ui/TextButton';
import { editStops, type DayEditor } from './useDayEditor';

/** The chips under a place's name: its trail's access, that it carries a line, and that it is only passed through. */
function Chips({ stop }: { stop: TripStop }) {
  if (!stop.line && !stop.via) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {stop.line?.kind === 'trail' ? <StatusChip status={stop.line.status} label={stop.line.statusLabel} /> : null}
      {stop.line ? <Badge label="Route line" /> : null}
      {stop.via ? <Badge label="Pass through" /> : null}
    </View>
  );
}

/**
 * What a day of a trip holds: its places in the order they are ridden (published trails and GPX tracks among them) and a note.
 * A one-day trip shows this straight on its page; a longer trip shows it for one day at a time in a sheet. Either way the host
 * renders `TripDaySheets` beside it, outside the scrolling content, and stops scrolling while `editor.dragging`.
 */
export function TripDayFields({ trip, index, single, editor }: { trip: Trip; index: number; single: boolean; editor: DayEditor }) {
  const day = trip.days?.[index];
  if (!day) return null;
  const stops = day.stops ?? [];
  return (
    <>
      <Text variant="labelMedium">Places</Text>
      {stops.length ? (
        <>
          <SortableList
            items={stops}
            keyOf={(s) => s.id}
            nameOf={(s) => s.name}
            onDragChange={editor.setDragging}
            // Moved by id on the day as it is now, so a change that arrived during the drag is not written over.
            onReorder={(from, to) => editStops(trip.id, day.id, (now) => moveStopTo(now, now.findIndex((s) => s.id === stops[from]?.id), to))}
            renderRow={(s) => {
              const finding = editor.finding.includes(s.id);
              return (
                <Card padded={false}>
                  <Row label={s.name} sub={placeDetail(s, finding)} right={s.line || s.via ? <Chips stop={s} /> : undefined} wrapRight chevron={false} onPress={() => editor.open({ type: 'place', id: s.id })} />
                  {needsSpot(s) ? <TextButton label="Find on map" tone="ink" onPress={() => editor.open({ type: 'find', id: s.id })} /> : null}
                  {needsTrailStart(s) && !finding ? <TextButton label="Get the trail start" tone="ink" onPress={() => { if (s.line?.kind === 'trail') void editor.getTrailStart(s.id, s.line.slug); }} /> : null}
                </Card>
              );
            }}
          />
          <Text variant="caption" tone="muted">{stops.length > 1 ? 'Tap a place to change it. Drag a handle to change the order.' : 'Tap the place to change it.'}</Text>
        </>
      ) : <Text variant="label" tone="muted">{single ? 'Where are you going? Add places in the order you will ride them.' : 'Where are you going this day? Add places in order.'}</Text>}
      {editor.note ? <Text variant="label" tone="stop" accessibilityLiveRegion="polite">{editor.note}</Text> : null}

      <Button icon={Plus} label="Add a place" onPress={() => editor.open({ type: 'add' })} />
      <ListCard>
        <Row icon={MapIcon} label="Add a trail" sub="A published trail, from its start" onPress={() => editor.open({ type: 'trail' })} />
        <Row icon={FileUp} label="Import a GPX file" sub="A track to follow from its start" onPress={() => void editor.importGpx()} />
      </ListCard>

      <Field label="Note" value={day.note ?? ''} onChangeText={(note) => useTrips.getState().setDay(trip.id, day.id, { note })} placeholder={single ? 'Breakfast first, back by 4' : 'Sleep in Manali'} maxLength={120} />
    </>
  );
}
