import type { ReactNode } from 'react';
import { View } from 'react-native';
import { space } from '@/theme/tokens';
import { Card } from '@/ui/Card';
import { Text } from '@/ui/Text';

/**
 * The chosen destination under its map: where, how far and how long, with what can be done with it (send it to another phone) grouped in the
 * same card. It sits below the map rather than over it, so the map stays clear and nothing can collide with a button underneath.
 */
export function DestinationCard({ name, summary, children }: { name: string; summary: string; children?: ReactNode }) {
  return (
    <Card style={{ marginTop: space[3], gap: space[3] }}>
      <View style={{ gap: space.half }}>
        <Text variant="bodyMedium" numberOfLines={2}>{name}</Text>
        <Text variant="label" tone="muted">{summary}</Text>
      </View>
      {children}
    </Card>
  );
}
