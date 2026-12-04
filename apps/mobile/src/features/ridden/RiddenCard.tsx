// The You page's distance card: the total on the wheels of a dark instrument plate, the way the bike itself keeps it. Before the first
// ride it does not show a lonely 0 km; it asks for the ride that turns the wheels over.

import type { ReactNode } from 'react';
import { View } from 'react-native';
import { asText, distanceKm, fromKm, getDistanceUnit } from '@/lib/units';
import type { Ride } from '@/store/rides';
import { Theme, useTheme } from '@/theme/ThemeProvider';
import { radius, space, size } from '@/theme/tokens';
import { Button } from '@/ui/Button';
import { InkFill } from '@/ui/InkFill';
import { Odometer } from '@/ui/Odometer';
import { odometer } from '@/ui/Odometer.tokens';
import { ScalePressable } from '@/ui/motion';
import { Text } from '@/ui/Text';
import { ridden as k } from './RiddenCard.tokens';
import { riddenSummary as summary } from './riddenSummary';

type Props = { rides: Ride[]; /** Start a ride (the empty state's button). */ onStart: () => void; /** Open the rides behind the card. */ onOpen: () => void };

/** The empty state's promise: what the first ride will give the rider. */
const EMPTY_LINE = 'Start a ride and Myto keeps the road, the time and the distance for you.';

/** Ridden with Myto Moto: the odometer, then rides, the longest ride and when riding began under a hairline. Always dark, like a dial. */
export function RiddenCard(props: Props) {
  return <Theme mode="dark" fixed><OdometerPlate {...props} /></Theme>;
}

function OdometerPlate({ rides, onStart, onOpen }: Props) {
  const { c } = useTheme();
  const s = summary(rides);
  // The wheels read in the rider's unit, as the rest of the app does; the You page re-draws when the unit changes.
  const unit = getDistanceUnit();
  const plate = (children: ReactNode) => (
    <View style={{ borderRadius: radius.card, padding: space[6], gap: space[5], overflow: 'hidden' }}>
      <InkFill always layer style={{ borderRadius: radius.card }} />
      {children}
    </View>
  );
  if (!s.count) {
    return plate(
      <>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[3] }}>
          <View accessible accessibilityLabel={unit === 'mi' ? '0 miles' : '0 kilometres'} style={{ flexDirection: 'row', gap: odometer.gap }}>
            {Array.from({ length: k.zeroDigits }, (_, i) => (
              <View key={i} style={{ width: odometer.width, height: odometer.height, borderRadius: odometer.radius, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="dataLarge" tone={i === k.zeroDigits - 1 ? 'ink' : 'muted'}>0</Text>
              </View>
            ))}
          </View>
          <Text variant="bodyMedium" tone="muted">{unit}</Text>
        </View>
        <View style={{ gap: space[2] }}>
          <Text variant="section">Every odometer starts at zero</Text>
          <Text variant="label" tone="muted">{EMPTY_LINE}</Text>
        </View>
        <Button label="Start your first ride" arrow onPress={onStart} />
      </>,
    );
  }
  return (
    <ScalePressable scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`Ridden with Myto Moto: ${asText(distanceKm(s.km))}, ${s.rides}. Open your ride log`} onPress={onOpen}>
      {plate(
        <>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[3] }}>
            <Odometer id={`you-${unit}`} km={fromKm(s.km)} label="Ridden with Myto Moto" />
            <Text variant="bodyMedium" tone="muted">{unit}</Text>
          </View>
          <View style={{ height: size.rule / 2, backgroundColor: c.line }} />
          <View style={{ flexDirection: 'row', gap: space[6] }}>
            <Fact value={`${s.count}`} label={s.count === 1 ? 'ride' : 'rides'} />
            <Fact value={asText(distanceKm(s.longest))} label="longest" />
            <Fact value={s.since} label="since" />
          </View>
        </>,
      )}
    </ScalePressable>
  );
}

function Fact({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ gap: space.half, flexShrink: 1 }}>
      <Text variant="data" numberOfLines={1}>{value}</Text>
      <Text variant="caption" tone="muted">{label}</Text>
    </View>
  );
}
