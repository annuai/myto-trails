import type { ReactNode } from 'react';
import { View } from 'react-native';
import { CalendarClock } from 'lucide-react-native';
import { todayISO } from '@/lib/dates';
import { dayTrail, rangeText, startTimeText, tripStatus, whenText } from '@/lib/tripPlan';
import { useTodos } from '@/store/todos';
import type { Trip } from '@/store/trips';
import { space } from '@/theme/tokens';
import { Card } from '@/ui/Card';
import { StatusChip } from '@/ui/Chip';
import { ProgressBar, useHeroFill } from '@/ui/HeroCard';
import { Icon } from '@/ui/Icon';
import { ScalePressable } from '@/ui/motion';
import { Text } from '@/ui/Text';

/**
 * A trip as a card: when it is, how many days, the access status of its trail, and how much is packed. Tap the card for the trip.
 * `footer` sits inside the card under the details (the start button), outside the tap target. `eyebrow` and `dayIndex` let a card
 * stand for one planned day of the trip rather than the trip as a whole.
 */
export function TripCard({ trip, onOpen, eyebrow: label, dayIndex, footer }: { trip: Trip; onOpen: () => void; eyebrow?: string; dayIndex?: number; footer?: ReactNode }) {
  const fill = useHeroFill();
  const today = todayISO();
  const status = tripStatus(trip, today);
  const todos = useTodos((s) => s.todos).filter((t) => t.tripId === trip.id);
  const done = todos.filter((t) => t.done).length;
  const trail = dayTrail(dayIndex === undefined ? trip.days?.find((d) => dayTrail(d)) : trip.days?.[dayIndex]);
  const eyebrow = label ?? (status === 'active' ? `In progress · ${whenText(trip, today)}` : status === 'ready' ? 'Trip day' : `Next trip · ${whenText(trip, today)}`);
  return (
    <Card fill={fill} style={{ gap: space[4] }}>
      <ScalePressable scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`${trip.name}, ${eyebrow}. Open the trip`} onPress={onOpen} style={{ gap: space[3] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Icon icon={CalendarClock} size={20} tone="muted" />
          <Text variant="label" tone="muted">{eyebrow}</Text>
        </View>
        <Text variant="hero">{trip.name}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
          <Text variant="data" tone="muted">{rangeText(trip)}{trip.startTime !== undefined ? ` · ${startTimeText(trip.startTime)}` : ''} · {trip.days?.length ?? 1} {(trip.days?.length ?? 1) === 1 ? 'day' : 'days'}</Text>
          {trail ? <StatusChip status={trail.status} label={trail.statusLabel} /> : null}
        </View>
        {todos.length ? (
          <View style={{ gap: space[2] }}>
            <ProgressBar value={done} max={todos.length} label="Packed" />
            <Text variant="label" tone="muted">{done} of {todos.length} packed</Text>
          </View>
        ) : null}
      </ScalePressable>
      {footer}
    </Card>
  );
}
