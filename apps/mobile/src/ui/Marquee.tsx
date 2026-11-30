// One line of text that rolls along when it does not fit, so nothing is cut off. It takes the same variant and tone as Text.

import { useEffect, useState, type ComponentProps } from 'react';
import { Animated, Easing, ScrollView, View } from 'react-native';
import { marqueePlan } from '@/lib/marquee';
import { marquee } from './Marquee.tokens';
import { useReducedMotion } from './motion';
import { Text } from './Text';
import { useAnimatedValue } from './useAnimatedValue';

type Props = Pick<ComponentProps<typeof Text>, 'variant' | 'tone' | 'style'> & { children: string };

/**
 * Still, and shortened with an ellipsis, while it fits or the phone asks for less motion. Otherwise it rests, rolls left and comes round
 * again behind a second copy of itself. A screen reader hears the line once.
 */
export function Marquee({ children, ...look }: Props) {
  const [boxW, setBoxW] = useState(0);
  const [textW, setTextW] = useState(0);
  const { scroll, slotW, distance, durationMs } = marqueePlan({ textW, boxW, reduced: useReducedMotion() });
  const x = useAnimatedValue(0);
  // Keyed on the plan's numbers, not the text: the line keeps rolling while its figures change.
  useEffect(() => {
    if (!scroll) return;
    const round = Animated.loop(Animated.sequence([Animated.delay(marquee.pauseMs), Animated.timing(x, { toValue: -distance, duration: durationMs, easing: Easing.linear, useNativeDriver: true })]));
    round.start();
    return () => { round.stop(); x.setValue(0); };
  }, [scroll, distance, durationMs, x]);
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={children} onLayout={(e) => setBoxW(e.nativeEvent.layout.width)}>
      {/* Measured apart from what is shown: inside a sideways scroller the text takes its full width, whatever the box. */}
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, right: 0, opacity: 0 }}>
        <Text {...look} numberOfLines={1} onLayout={(e) => setTextW(e.nativeEvent.layout.width)}>{children}</Text>
      </ScrollView>
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {scroll ? (
          <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false}>
            <Animated.View style={{ flexDirection: 'row', gap: marquee.gap, transform: [{ translateX: x }] }}>
              {[0, 1].map((copy) => <View key={copy} style={{ minWidth: slotW }}><Text {...look} numberOfLines={1}>{children}</Text></View>)}
            </Animated.View>
          </ScrollView>
        ) : <Text {...look} numberOfLines={1}>{children}</Text>}
      </View>
    </View>
  );
}
