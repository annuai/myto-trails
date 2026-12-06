// Four ideas for the Dash's "Your latest ride" card, drawn with a sample ride so they can be compared side by side. Dev builds only.
// A (the toll ticket) is the one built into the Dash (`features/ride/RideTicket`); B to D are kept here on purpose, for later.

import { View } from 'react-native';
import { Redirect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import type { LatLng } from '@/lib/geo';
import { Theme, useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { Card, Surface } from '@/ui/Card';
import { BackHeader, PageTitle, SectionTitle } from '@/ui/Header';
import { InkFill } from '@/ui/InkFill';
import { RideMap } from '@/ui/RideMap';
import { RideTicket } from '@/features/ride/RideTicket';
import type { Ride } from '@/store/rides';
import { Screen } from '@/ui/Screen';
import { Text } from '@/ui/Text';
import { rideCards as k } from './ride-cards.tokens';

/** The ride in the screenshot: an evening run out of the city to the north-west, 7.1 km in 14 minutes. */
const ride = {
  name: '3 Dec evening ride', start: '18:42', end: '18:56', minutes: 14, km: 7.1, topKmh: 71,
  points: Array.from({ length: 48 }, (_, i): LatLng => ({ lat: 13.03 + i * 0.0009 + 0.0012 * Math.sin(i / 4), lng: 77.54 - i * 0.0014 + 0.0008 * Math.sin(i / 7) })),
};

export default function RideCardsDev() {
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <Screen>
      <BackHeader title="Dev" />
      <PageTitle sub="Four ideas for the latest ride card, each from a real object. Same ride in each.">Ride card ideas</PageTitle>
      <SectionTitle first>A. Toll ticket</SectionTitle>
      <Ticket />
      <SectionTitle>B. Survey sheet</SectionTitle>
      <Sheet />
      <SectionTitle>C. Instrument cluster</SectionTitle>
      <Cluster />
      <SectionTitle>D. Postcard</SectionTitle>
      <Postcard />
    </Screen>
  );
}

/** A. The toll ticket, as built for the Dash, with the sample ride. */
function Ticket() {
  const r: Ride = { id: 'sample-ticket', name: ride.name, startedAt: new Date(2026, 11, 3, 18, 42).getTime(), durationSec: ride.minutes * 60, distanceKm: ride.km, maxKmh: ride.topKmh, points: ride.points, waypoints: [] };
  return <RideTicket ride={r} rides={[r]} />;
}

/** B. A sheet of the survey map: the real map with the sheet's marginalia, the numbers as one sentence. */
function Sheet() {
  const { c } = useTheme();
  return (
    <Card padded={false}>
      <View>
        <RideMap points={ride.points} height={k.sheetHeight} />
        {/* The sheet's marginalia: which sheet and when, and north, as printed on a survey map. */}
        <View pointerEvents="none" style={{ position: 'absolute', top: space[3], left: space[3], paddingHorizontal: space[2], paddingVertical: space[1], borderRadius: radius.chip, backgroundColor: c.card }}>
          <Text variant="caption" tone="muted">Sheet · 3 Dec · {ride.start}</Text>
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', bottom: space[3], right: space[3], paddingHorizontal: space[2], paddingVertical: space[1], borderRadius: radius.chip, backgroundColor: c.card }}>
          <Text variant="caption">N ↑</Text>
        </View>
      </View>
      <View style={{ padding: space[5], gap: space[2] }}>
        <Text variant="section">{ride.name}</Text>
        <Text variant="body" tone="muted">
          <Text variant="body">{ride.minutes} minutes</Text>, <Text variant="body">{ride.km} km</Text>, touched <Text variant="body">{ride.topKmh} km/h</Text>.
        </Text>
      </View>
    </Card>
  );
}

/** C. The bike's own dash: a speedo arc with the needle parked at the top speed, the trip meter and the ride clock. Always dark. */
function Cluster() {
  return <Theme mode="dark" fixed><ClusterPlate /></Theme>;
}

function ClusterPlate() {
  const { c } = useTheme();
  const R = k.dial / 2 - k.dialStroke;
  const start = 90 + (360 - k.dialSweep) / 2; // the arc opens at the bottom, like a speedo
  const at = (kmh: number) => ((start + (kmh / k.dialMaxKmh) * k.dialSweep) * Math.PI) / 180;
  const pt = (a: number, r: number) => [k.dial / 2 + Math.cos(a) * r, k.dial / 2 + Math.sin(a) * r] as const;
  const arc = (to: number) => { const [x0, y0] = pt(at(0), R), [x1, y1] = pt(at(to), R); const big = (to / k.dialMaxKmh) * k.dialSweep > 180 ? 1 : 0; return `M${x0} ${y0}A${R} ${R} 0 ${big} 1 ${x1} ${y1}`; };
  const [nx, ny] = pt(at(ride.topKmh), R - k.dialTick - 4);
  return (
    <View style={{ borderRadius: radius.card, padding: space[5], gap: space[4], overflow: 'hidden' }}>
      <InkFill always layer style={{ borderRadius: radius.card }} />
      {/* The night map across the top of the plate, as a navigation screen sits above the dials. */}
      <View style={{ marginHorizontal: -space[5], marginTop: -space[5] }}><RideMap points={ride.points} dark tint="night" height={k.clusterMap} /></View>
      <Text variant="bodyMedium">{ride.name}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[5] }}>
        <View style={{ width: k.dial, height: k.dial }}>
          <Svg width={k.dial} height={k.dial}>
            <Path d={arc(k.dialMaxKmh)} stroke={c.raised} strokeWidth={k.dialStroke} fill="none" strokeLinecap="round" />
            <Path d={arc(ride.topKmh)} stroke={c.record} strokeWidth={k.dialStroke} fill="none" strokeLinecap="round" />
            {Array.from({ length: 8 }, (_, i) => { const a = at((i * k.dialMaxKmh) / 7); const [x0, y0] = pt(a, R - k.dialStroke); const [x1, y1] = pt(a, R - k.dialStroke - k.dialTick); return <Line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke={c.muted} strokeWidth={1.5} />; })}
            <Line x1={k.dial / 2} y1={k.dial / 2} x2={nx} y2={ny} stroke={c.ink} strokeWidth={k.needle} strokeLinecap="round" />
            <Circle cx={k.dial / 2} cy={k.dial / 2} r={k.needle * 2} fill={c.ink} />
          </Svg>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: space[2], alignItems: 'center' }}>
            <Text variant="dataLarge">{ride.topKmh}</Text>
            <Text variant="caption" tone="muted">km/h top</Text>
          </View>
        </View>
        <View style={{ flex: 1, gap: space[4] }}>
          <Readout label="TRIP" value={ride.km.toFixed(1).padStart(5, '0')} unit="km" />
          <Readout label="RIDE" value={`00:${String(ride.minutes).padStart(2, '0')}`} unit="h:m" />
        </View>
      </View>
    </View>
  );
}

function Readout({ label, value, unit }: { label: string; value: string; unit: string }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="caption" tone="muted">{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
        <View style={{ paddingHorizontal: space[2], paddingVertical: space[1], borderRadius: radius.control, backgroundColor: c.raised }}><Text variant="dataLarge">{value}</Text></View>
        <Text variant="label" tone="muted">{unit}</Text>
      </View>
    </View>
  );
}

/** D. A postcard of the ride: the map tinted with the evening it was ridden in, fading into paper under the title and numbers. */
function Postcard() {
  const { c } = useTheme();
  const stops = c.sky.dusk;
  return (
    <Surface>
      <View style={{ height: k.postcardHeight }}>
        <RideMap points={ride.points} height={k.postcardHeight} />
        {/* The evening's light over the map, then the card's paper rising from the bottom so the title sits on it. */}
        {stops.length > 1 ? <LinearGradient pointerEvents="none" colors={stops as unknown as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: k.postcardTint }} /> : null}
        <LinearGradient pointerEvents="none" colors={[`${c.card}00`, c.card]} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: k.postcardFade }} />
      </View>
      <View style={{ padding: space[5], paddingTop: 0, gap: space[3] }}>
        <Text variant="title">Evening, 3 Dec</Text>
        <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
          {[`${ride.minutes} min`, `${ride.km} km`, `${ride.topKmh} km/h top`].map((s) => (
            <View key={s} style={{ paddingHorizontal: space[3], paddingVertical: space[1], borderRadius: radius.chip, backgroundColor: c.card }}><Text variant="labelMedium">{s}</Text></View>
          ))}
        </View>
      </View>
    </Surface>
  );
}

