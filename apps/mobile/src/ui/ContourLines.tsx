// The Contour look's signature: faint topographic lines over the top of a page, fading out as the page goes down. Drawn with SVG (no
// extra canvas), only when the theme asks for them, and still: they are worked out once on layout and then stay put, so they cost
// nothing while you read. One terrain per page: lines on cards as well read as two maps laid over each other.

import { useMemo, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTheme } from '@/theme/ThemeProvider';
import { contourLines } from './ContourLines.tokens';
import { splitAlpha } from '@/theme/color';
import { contourPaths } from './contourPaths';

type Props = {
  /** Picks the hill, so each card keeps its own lines. */
  seed?: number;
  /** Moves the lines a little against the page as it scrolls (a gentle parallax); a scroll position from `Screen`. */
  drift?: Animated.AnimatedInterpolation<number> | Animated.Value;
};

/** Fills its parent behind the content; ignores touches and screen readers. Callers draw it only when the theme recipe asks (`page.contour`). */
export function ContourLines({ seed = 1, drift }: Props) {
  const { c } = useTheme();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const paths = useMemo(() => contourPaths({ ...box, seed }), [box, seed]);
  // The alpha goes in `stopOpacity`: the phones ignore it inside a stop's colour (see `splitAlpha`).
  const ink = splitAlpha(c.contour);
  const shift = drift ? Animated.multiply(drift, contourLines.parallax) : 0;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}
      onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (width !== box.width || height !== box.height) setBox({ width, height }); }}>
      {paths.length ? (
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: shift }] }]}>
          <Svg width={box.width} height={box.height}>
            {/* The lines fade towards the bottom, so the terrain has no hard lower edge where the page's content takes over. */}
            <Defs>
              <LinearGradient id="contourFade" x1="0" y1="0" x2="0" y2={box.height} gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor={ink.color} stopOpacity={ink.alpha} />
                <Stop offset={contourLines.fadeFrom} stopColor={ink.color} stopOpacity={ink.alpha} />
                <Stop offset="1" stopColor={ink.color} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {paths.map((p, i) => <Path key={i} d={p.d} stroke="url(#contourFade)" strokeWidth={p.index ? contourLines.index : contourLines.line} fill="none" />)}
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}
