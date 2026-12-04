import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { buzz } from '@/lib/haptics';
import { ArrowRight, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { fixed, opacity, space, size } from '@/theme/tokens';
import { Icon } from './Icon';
import { InkFill } from './InkFill';
import { Text } from './Text';
import { ScalePressable } from './motion';
import { button } from './Button.tokens';

/** `emergency` is a solid red with white text, for calling for help: it must not take the dark theme's near-black card colour. */
type Variant = 'primary' | 'accent' | 'soft' | 'danger' | 'emergency';
type Props = {
  label: string; onPress?: () => void; variant?: Variant; icon?: LucideIcon; arrow?: boolean;
  big?: boolean; disabled?: boolean; align?: 'center' | 'between'; trailing?: string; flex?: boolean;
  /** Read by screen readers instead of `label`, for a button whose visible text needs the object it acts on ('Delete' becomes 'Delete Karnataka'). */ accessibilityLabel?: string;
  /** Set when a soft button sits on a Card, so its fill differs from the card's. */ onCard?: boolean;
};

/** The app's button, in several variants, with an optional icon and arrow. */
export function Button({ label, onPress, variant = 'primary', icon, arrow, big, disabled, align, trailing, flex, onCard, accessibilityLabel }: Props) {
  const { c, theme } = useTheme();
  const look = theme.recipes.button;
  const filled = variant === 'primary' || variant === 'accent';
  const bg = { primary: undefined, accent: undefined, soft: onCard ? c.raised : c.card, danger: onCard ? c.raised : c.card, emergency: fixed.stopFill }[variant];
  const fg = (variant === 'primary' ? 'onInk' : variant === 'accent' ? 'onInk' : variant === 'danger' ? 'stop' : 'ink') as 'onInk' | 'ink' | 'stop';
  const fgColor = variant === 'accent' ? c.accentInk : variant === 'emergency' ? fixed.white : undefined;
  const between = (align ?? (arrow || trailing ? 'between' : 'center')) === 'between';
  return (
    <ScalePressable scaleTo={0.97}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress && look.haptic ? () => { buzz.tick(); onPress(); } : onPress}
      style={({ pressed }) => ({
        minHeight: big ? size.bigButton : size.button, borderRadius: look.radius, paddingHorizontal: space[5], backgroundColor: bg,
        // A filled button glows in its own colour where the look has lift; a soft one gets the card's lit top edge instead.
        // The fill's own first colour sits under it too, so the shadow is drawn from a solid shape and not worked out from the gradient.
        ...(look.lift && filled && !disabled ? { ...look.lift, shadowColor: variant === 'accent' ? c.accentFill.colors[0] : c.glow, backgroundColor: (variant === 'accent' ? c.accentFill : c.inkFill).colors[0] } : null),
        ...(look.sheen && !filled ? { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line, borderTopColor: c.rim } : null),
        flexDirection: 'row', alignItems: 'center', justifyContent: between ? 'space-between' : 'center', gap: space[3],
        opacity: disabled ? opacity.disabled : pressed ? opacity.pressed : 1, flex: flex ? 1 : undefined,
      })}
    >
      {variant === 'primary' ? <InkFill layer style={{ borderRadius: look.radius }} /> : null}
      {variant === 'accent' ? <InkFill layer fill={c.accentFill} style={{ borderRadius: look.radius }} /> : null}
      {/* A soft light across the top half of a filled button, as if lit from above. */}
      {look.sheen && filled ? <LinearGradient pointerEvents="none" colors={c.sheen as [string, string]} style={[StyleSheet.absoluteFill, { bottom: '45%', borderTopLeftRadius: look.radius, borderTopRightRadius: look.radius }]} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        {icon ? <Icon icon={icon} size={22} tone={fg} color={fgColor} /> : null}
        <Text variant="bodyMedium" tone={fg} style={[big && { fontSize: button.bigLabel }, fgColor ? { color: fgColor } : null]}>{label}</Text>
      </View>
      {trailing ? <Text variant="data" tone="muted">{trailing}</Text> : null}
      {/* In a View: on the web a bare icon is not positioned, so the ink fill layer would paint over it. */}
      {arrow ? <View><Icon icon={ArrowRight} size={20} tone={fg} /></View> : null}
    </ScalePressable>
  );
}
