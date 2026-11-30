import { useState } from 'react';
import { View } from 'react-native';
import { ArrowDown, ArrowUp, MapPin, Trash2 } from 'lucide-react-native';
import { needsSpot, needsTrailStart, patchStop, placeDetail } from '@/lib/tripDayView';
import { moveStop, removeStop, STOP_KINDS, type TripStop } from '@/lib/tripStops';
import { space } from '@/theme/tokens';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { ChoiceChip } from '@/ui/Chip';
import { Field } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';
import { editStops, type DayEditor } from './useDayEditor';

type Props = { tripId: string; dayId: string; stops: TripStop[]; stop: TripStop; editor: DayEditor };

/** The name box keeps its own text, so it can be cleared and retyped; an empty one is not saved. */
function NameField({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  const [text, setText] = useState(name);
  return <Field label="Name" value={text} maxLength={60} onChangeText={(t) => { setText(t); if (t.trim()) onChange(t.trim()); }} />;
}

function PlaceFields({ tripId, dayId, stops, stop, editor }: Props) {
  const change = (patch: Partial<Omit<TripStop, 'id'>>) => editStops(tripId, dayId, (now) => patchStop(now, stop.id, patch));
  const i = stops.findIndex((s) => s.id === stop.id);
  const finding = editor.finding.includes(stop.id);
  return (
    <>
      <Text variant="label" tone="muted">{placeDetail(stop, finding)}</Text>
      {/* A trail keeps its published name: it is what the day and the ride call it. */}
      {stop.line?.kind === 'trail' ? <Text variant="bodyMedium">{stop.name}</Text> : <NameField name={stop.name} onChange={(name) => change({ name })} />}
      {needsSpot(stop) ? <Button variant="soft" icon={MapPin} label="Find on map" onPress={() => editor.open({ type: 'find', id: stop.id })} /> : null}
      {needsTrailStart(stop) ? <Button variant="soft" icon={MapPin} label="Get the trail start" disabled={finding} onPress={() => { if (stop.line?.kind === 'trail') void editor.getTrailStart(stop.id, stop.line.slug); }} /> : null}
      {editor.note ? <Text variant="label" tone="stop">{editor.note}</Text> : null}
      {/* A trail or track is ridden from its start: it has no kind, and is never only passed through. */}
      {stop.line ? null : (
        <>
          <Text variant="labelMedium">What it is for</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {STOP_KINDS.map((k) => <ChoiceChip key={k.kind} label={k.label} selected={stop.kind === k.kind} onPress={() => change({ kind: k.kind })} />)}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <View style={{ flex: 1, gap: space.half }}>
              <Text variant="bodyMedium">Pass through</Text>
              <Text variant="label" tone="muted">The road goes by here. You are not asked about arriving.</Text>
            </View>
            <Checkbox checked={!!stop.via} label="Pass through" onChange={(via) => change({ via: via || undefined })} />
          </View>
        </>
      )}
      {/* The way to move a place when the list is longer than the screen: dragging does not scroll it. */}
      {stops.length > 1 ? (
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <Button flex variant="soft" icon={ArrowUp} label="Move up" disabled={i <= 0} onPress={() => editStops(tripId, dayId, (now) => moveStop(now, stop.id, -1))} />
          <Button flex variant="soft" icon={ArrowDown} label="Move down" disabled={i < 0 || i >= stops.length - 1} onPress={() => editStops(tripId, dayId, (now) => moveStop(now, stop.id, 1))} />
        </View>
      ) : null}
      <Button variant="danger" icon={Trash2} label="Remove from this day" onPress={() => { editor.close(); editStops(tripId, dayId, (now) => removeStop(now, stop.id)); }} />
    </>
  );
}

/** One place of a day: its name (not a trail's), what it is for, pass through, where it sits in the order, and removing it. Changes save as they are made. */
export function PlaceSheet({ tripId, dayId, stops, stop, editor, onClose }: Omit<Props, 'stop'> & { stop: TripStop | undefined; onClose: () => void }) {
  // The last place shown is kept, so the sheet still has its contents while it slides away.
  const [last, setLast] = useState(stop);
  if (stop && stop !== last) setLast(stop);
  const shown = stop ?? last;
  return (
    <Sheet open={!!stop} title="Place" onClose={onClose} footer={<Button label="Done" onPress={onClose} />}>
      {shown ? <PlaceFields key={shown.id} tripId={tripId} dayId={dayId} stops={stops} stop={shown} editor={editor} /> : null}
    </Sheet>
  );
}
