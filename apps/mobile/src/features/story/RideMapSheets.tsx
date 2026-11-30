// A finished ride's map, opened from its story: a map to move about on, and a sheet over it for the waypoint that was picked.

import { useCallback, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { Map } from 'lucide-react-native';
import { mapsPlaceUrl } from '@/lib/navigate';
import { WAYPOINT_LABEL } from '@/lib/waypointKinds';
import type { LatLng } from '@/lib/geo';
import type { Waypoint } from '@/store/rides';
import { radius, space } from '@/theme/tokens';
import { Button } from '@/ui/Button';
import { ChoiceChip } from '@/ui/Chip';
import { ListCard, Row } from '@/ui/ListCard';
import { OsmMap } from '@/ui/map/OsmMap';
import { Sheet } from '@/ui/Sheet';
import { useLayout } from '@/ui/useLayout';
import { rideMapSheet } from './RideMapSheets.tokens';

const nameOf = (w: Waypoint, i: number) => w.name || `Waypoint ${i + 1}`;

/** Render it in the screen's `overlay`: the two sheets stack, the waypoint over the map. */
export function RideMapSheets({ open, onClose, points, breaks, waypoints }: { open: boolean; onClose: () => void; points: LatLng[]; breaks?: number[]; waypoints: Waypoint[] }) {
  const { landscape } = useLayout();
  /** The waypoint last picked is kept after its sheet is closed, so the sheet slides away with its words still in it. */
  const [picked, setPicked] = useState({ index: 0, open: false });
  const pick = useCallback((index: number) => setPicked({ index, open: true }), []);
  const unpick = () => setPicked((p) => ({ ...p, open: false }));
  const w = waypoints[picked.index];
  return (
    <>
      {/* The sheet does not scroll: a drag on the map must move the map. So the waypoints sit in a row that scrolls sideways. */}
      <Sheet open={open} title="Ride map" onClose={() => { unpick(); onClose(); }} scrollEnabled={false}>
        <OsmMap height={landscape ? rideMapSheet.heightLandscape : rideMapSheet.height} radius={radius.card} track={points} trackBreaks={breaks} waypoints={waypoints} onWaypoint={pick} />
        {waypoints.length ? (
          // The same choice without aiming at a dot, and the way in for a screen reader, which cannot press inside the map.
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              {waypoints.map((p, i) => <ChoiceChip key={i} raised label={nameOf(p, i)} onPress={() => pick(i)} />)}
            </View>
          </ScrollView>
        ) : null}
      </Sheet>
      {w ? (
        <Sheet open={open && picked.open} title={nameOf(w, picked.index)} onClose={unpick}>
          <ListCard>
            <Row label="Kind" value={w.kind ? WAYPOINT_LABEL[w.kind] : 'Waypoint'} />
            <Row label="Coordinates" mono value={`${w.lat.toFixed(5)}, ${w.lng.toFixed(5)}`} />
          </ListCard>
          <Button icon={Map} label="Open in Google Maps" onPress={() => { void Linking.openURL(mapsPlaceUrl(w)).catch(() => undefined); }} />
        </Sheet>
      ) : null}
    </>
  );
}
