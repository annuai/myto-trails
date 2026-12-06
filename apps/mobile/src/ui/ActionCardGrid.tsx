// A grid of coloured action cards.

import { View } from 'react-native';
import { ArrowUpRight, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { Surface } from './Card';
import { Icon } from './Icon';
import { Text } from './Text';
import { ScalePressable } from './motion';
import { actionCard } from './ActionCardGrid.tokens';

/** One card: its colour, icon, title, detail and what a tap does. */
export type ActionCardItem = { key: 'clay' | 'sage' | 'sand' | 'sky'; icon: LucideIcon; title: string; detail: string; onPress: () => void };

/**
 * Four cards in two rows of two. Each is a colour of its own (`cardTint`, so it is the same card in the same colour every time),
 * with the icon top left and the title and what is true right now at the bottom. Four, never more: this is a shortcut, not a menu.
 * Each is a `Surface`, so a theme lights and lifts it like every other card; Contour fills it with its tint as a gradient, seats the
 * icon in a soft well and adds an arrow, so the tile reads as a way somewhere rather than a coloured box.
 */
export function ActionCardGrid({ items }: { items: ActionCardItem[] }) {
  const { c, theme } = useTheme();
  const { well } = theme.recipes.card;
  const rows = [items.slice(0, 2), items.slice(2, 4)];
  return (
    <View style={{ gap: space[3] }}>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space[3] }}>
          {row.map((it) => (
            <ScalePressable key={it.key} scaleTo={0.97} accessibilityRole="button" accessibilityLabel={`${it.title}. ${it.detail}`} onPress={it.onPress} style={{ flex: 1 }}>
              <Surface fill={c.tintFill[it.key]} style={{ flex: 1, minHeight: actionCard.minHeight, padding: space[4], gap: well ? space[3] : 0, justifyContent: 'space-between' }}>
                {well ? (
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                    <View style={{ width: actionCard.well, height: actionCard.well, borderRadius: radius.chip, backgroundColor: c.well, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon icon={it.icon} size={actionCard.wellIcon} />
                    </View>
                    <Icon icon={ArrowUpRight} size={actionCard.go} color={c.tintMuted} />
                  </View>
                ) : <Icon icon={it.icon} size={actionCard.icon} />}
                <View style={{ gap: space.half }}>
                  <Text variant="bodyMedium" numberOfLines={1}>{it.title}</Text>
                  {/* tintMuted, not muted: the grey that reads on every stop of the four tints (Contour's run deep). */}
                  <Text variant="caption" numberOfLines={2} style={{ color: c.tintMuted, minHeight: actionCard.detailHeight }}>{it.detail}</Text>
                </View>
              </Surface>
            </ScalePressable>
          ))}
        </View>
      ))}
    </View>
  );
}
