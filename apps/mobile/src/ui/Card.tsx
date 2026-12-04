import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type InkFill as Fill } from '@/theme/tokens';
import { InkFill } from './InkFill';

type SurfaceProps = {
  children?: ReactNode;
  /** What the surface is filled with: the card colour unless given (a tint's `c.tintFill[key]`, a sky). */
  fill?: Fill;
  /** The corner radius: a card's unless given (a control-sized surface passes `radius.control`). */
  corner?: number;
  /** Styles for the inside (padding, layout). Margins, `flex`, `alignSelf` and `width` go to the outside, which carries the shadow. */
  style?: ViewStyle;
};

/**
 * Every raised surface of the app is drawn here, so a theme changes all of them at once (`recipes.card`): a lit top edge (`rim`) and a
 * coloured lift off the page (`lift`) in Contour, a plain flat fill in Survey. Hand-built cards, tiles and dialogs use it instead of
 * painting `c.card` themselves, or they would stay flat while the cards around them glow.
 */
export function Surface({ children, fill, corner = radius.card, style }: SurfaceProps) {
  const { c, theme } = useTheme();
  const { rim, lift } = theme.recipes.card;
  const gradient = fill && fill.colors.length > 1;
  // A solid colour under a gradient too: the shadow needs an opaque view to fall from (iOS), and it shows for a frame before the gradient paints.
  const base = fill ? fill.colors[fill.colors.length - 1]! : c.card;
  const surface: ViewStyle = { backgroundColor: base, borderRadius: corner, overflow: 'hidden' };
  const edge = rim ? { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line, borderTopColor: c.rim } : null;
  if (!lift) {
    return (
      <View style={[surface, edge, style]}>
        {gradient ? <InkFill layer fill={fill} style={{ borderRadius: corner }} /> : null}
        {children}
      </View>
    );
  }
  // A lifted surface needs an outer view for the shadow: `overflow: hidden` (which keeps photos inside the corners) would clip it.
  const { margin, marginTop, marginBottom, marginHorizontal, marginVertical, flex, flexGrow, flexBasis, alignSelf, width, maxWidth, ...inner } = StyleSheet.flatten(style) ?? {};
  return (
    <View style={[{ borderRadius: corner, backgroundColor: base, ...lift, shadowColor: c.glow }, { margin, marginTop, marginBottom, marginHorizontal, marginVertical, flex, flexGrow, flexBasis, alignSelf, width, maxWidth }]}>
      <View style={[surface, edge, inner, flex || flexGrow ? { flexGrow: 1 } : null]}>
        {gradient ? <InkFill layer fill={fill} style={{ borderRadius: corner }} /> : null}
        {children}
      </View>
    </View>
  );
}

/**
 * The theme's lit edge alone, for surfaces that float and carry their own shadow (dialogs, toasts): with it they share the cards' rim
 * in Contour without a second shadow under the one they have. Empty in Survey.
 */
export function useSurfaceEdge(): ViewStyle | null {
  const { c, theme } = useTheme();
  return theme.recipes.card.rim ? { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line, borderTopColor: c.rim } : null;
}

type Props = { children: ReactNode; padded?: boolean; style?: ViewStyle; /** A tint or sky instead of the card colour. */ fill?: Fill };

/** Soft rounded surface with the card's padding. Never nest a Card in a Card; use rows and spacing inside. */
export function Card({ children, padded = true, style, fill }: Props) {
  return <Surface fill={fill} style={{ padding: padded ? space[5] : 0, ...StyleSheet.flatten(style) }}>{children}</Surface>;
}
