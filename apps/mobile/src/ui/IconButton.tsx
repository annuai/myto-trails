// A round button that holds an icon.

import type { LucideIcon } from 'lucide-react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { useSurfaceEdge } from './Card';
import { Icon } from './Icon';
import { ScalePressable } from './motion';

type Props = { icon: LucideIcon; label: string; onPress?: () => void; plain?: boolean; size?: number; /** Looks pressed in (filled with the accent) while its panel or mode is on; a screen reader hears it as selected. */ selected?: boolean; tone?: 'ink' | 'muted' | 'accent' | 'stop' };

/** An icon button with an accessibility label. */
export function IconButton({ icon, label, onPress, plain, selected, size = 48, tone = 'ink' }: Props) {
  const { c, theme } = useTheme();
  // A filled icon button is a small raised surface: in Contour it takes the cards' lit edge and lift, so it sits with them.
  const rim = useSurfaceEdge();
  const edge = plain ? null : rim;
  const lift = plain ? null : theme.recipes.card.lift;
  return (
    <ScalePressable scaleTo={0.9}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: selected ? c.accent : plain ? (pressed ? c.line : 'transparent') : pressed ? c.raised : c.card,
        ...edge, ...(lift ? { ...lift, shadowColor: c.glow } : null),
      })}
    >
      <Icon icon={icon} size={22} tone={tone} color={selected ? c.accentInk : undefined} />
    </ScalePressable>
  );
}
