// The Dash's latest ride as a slip torn from a roll, like a toll or fuel ticket: the date and number, the route on the map, then the
// ride as printed lines with dotted leaders. Every ride gets one; the number counts up from the rider's first.

import { View } from 'react-native';
import type { Ride } from '@/store/rides';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, size } from '@/theme/tokens';
import { Surface } from '@/ui/Card';
import { RideMap } from '@/ui/RideMap';
import { Text } from '@/ui/Text';
import { rideTicket as k } from './RideTicket.tokens';
import { ticketText } from './ticketText';

export function RideTicket({ ride, rides }: { ride: Ride; rides: readonly Ride[] }) {
  const { c } = useTheme();
  const t = ticketText(ride, rides);
  return (
    <Surface corner={radius.control} style={{ padding: space[5], paddingTop: space[6], gap: space[4] }}>
      {/* The torn edge: holes of the page's own paper along the top, half cut off by the slip's edge. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: -k.hole / 2, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: k.holeGap }}>
        {Array.from({ length: k.holes }, (_, i) => <View key={i} style={{ width: k.hole, height: k.hole, borderRadius: k.hole / 2, backgroundColor: c.paper }} />)}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space[3] }}>
        <Text variant="labelMedium">{t.stamp}</Text>
        {t.serial ? <Text variant="data" tone="muted">{t.serial}</Text> : <Text variant="label" tone="muted">Sample</Text>}
      </View>
      <View style={{ borderRadius: radius.control, overflow: 'hidden' }}>
        <RideMap points={ride.points} breaks={ride.breaks} height={k.map} />
      </View>
      <View style={{ gap: space[2] }}>
        <Text variant="bodyMedium" numberOfLines={1}>{ride.name}</Text>
        {t.lines.map((l) => (
          <View key={l.label} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
            <Text variant="data" tone="muted">{l.label}</Text>
            {/* The dotted leader a till prints between a line's name and its amount. */}
            <View style={{ flex: 1, borderBottomWidth: k.leader, borderStyle: 'dotted', borderColor: c.edge, marginBottom: space[1] }} />
            <Text variant="data">{l.value}</Text>
          </View>
        ))}
      </View>
      <View style={{ borderTopWidth: size.rule, borderStyle: 'dashed', borderColor: c.edge, paddingTop: space[3] }}>
        <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>Tap for the whole story</Text>
      </View>
    </Surface>
  );
}
