import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Check } from 'lucide-react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { Surface } from '@/ui/Card';
import { Icon } from '@/ui/Icon';
import { ScalePressable } from '@/ui/motion';
import { Text } from '@/ui/Text';

export type Tint = 'clay' | 'sage' | 'sand' | 'sky';

/**
 * One answer to "Where are you going?": a quiet card the rider taps to choose. The chosen one takes its own soft gradient, a small check and
 * whatever it needs (a place, a terrain); the others stay plain. No radio dots and no outline: colour, the check and the open card say which.
 */
export function DestinationOption({ title, sub, selected, onSelect, tint, children }: { title: string; sub?: string; selected: boolean; onSelect: () => void; tint: Tint; children?: ReactNode }) {
  const { c } = useTheme();
  return (
    <ScalePressable scaleTo={0.985} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={sub ? `${title}. ${sub}` : title} onPress={onSelect}>
      <Surface fill={selected ? c.tintFill[tint] : undefined} style={{ padding: space[5], gap: space[4] }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[3] }}>
          <View style={{ flex: 1, gap: space[1] }}>
            <Text variant="bodyMedium">{title}</Text>
            {sub ? <Text variant="label" tone="muted" numberOfLines={selected ? undefined : 1}>{sub}</Text> : null}
          </View>
          {selected ? <Icon icon={Check} size={20} tone="ink" /> : null}
        </View>
        {selected ? children : null}
      </Surface>
    </ScalePressable>
  );
}
