import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LatLng } from '@/lib/geo';
import { withAlpha } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { Surface } from './Card';
import { InkFill } from './InkFill';
import { useMapDark } from './map/useMapDark';
import { RideMap } from './RideMap';
import { rideHero as k } from './RideHero.tokens';

type Props = {
  points: LatLng[];
  breaks?: number[];
  waypoints?: LatLng[];
  /** Inks the route on (see `RideMap`), in step with the figures counting up. */
  ink: { play: boolean; run: number };
  /** Opens the map larger. */
  onPress: () => void;
  children: ReactNode;
};

/**
 * The ride story's headline card: the ride's real map, its streets faded back under a veil of the card's colour, with the recorded route
 * crisp on top and inking on as the figures count up. A fade from the left keeps the figures readable; the route shows through it. The
 * whole card opens the map larger. A ride with too few points for a map shows its drawn route instead (`RideMap`).
 */
export function RideHero({ points, breaks, waypoints, ink, onPress, children }: Props) {
  const { c, mode } = useTheme();
  // The map turns what it is asked for over under inverted colours, and `mode` is already turned over: passed as it is, it flips twice and a
  // dark map sits under a light veil. Turning it once here makes the map come out in the card's own mode.
  const mapAsk = useMapDark(mode === 'dark');
  const fade = { colors: [withAlpha(c.card, k.fade.alpha), withAlpha(c.card, 0)], start: { x: 0, y: 0 }, end: { x: k.fade.to, y: 0 } };
  return (
    <Surface style={{ height: k.height, marginBottom: space[2] }}>
      <View style={StyleSheet.absoluteFill}>
        {/* The map's own style follows the card's mode, so the veil tints streets of the same darkness rather than greying light ones. */}
        <RideMap height={k.height} dark={mapAsk} points={points} breaks={breaks} waypoints={waypoints} ink={ink} veil={withAlpha(c.card, k.veil)} onPress={onPress} />
      </View>
      <InkFill layer fill={fade} />
      {/* The figures let a tap fall through to the map, so the whole card opens it. */}
      <View pointerEvents="none" style={{ padding: space[6], gap: space[1] }}>{children}</View>
    </Surface>
  );
}
