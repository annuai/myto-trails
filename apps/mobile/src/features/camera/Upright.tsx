import { useEffect, useRef, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useOrientation } from 'react-native-vision-camera';

const TURN_MS = 250;
const DEGREES = ['up', 'right', 'down', 'left'] as const; // clockwise quarter turns

/**
 * The camera screen stays in portrait, as the iPhone Camera does; only what is drawn on it turns, so it reads upright however the phone is held.
 * `rotation` is the turn (degrees, kept running so a step from -90 to 90 turns through 180 rather than spinning back the long way) that makes things upright.
 */
export function useUprightRotation() {
  const held = useOrientation('device') ?? 'up';
  const angle = useSharedValue(0);
  const now = useRef(0);
  useEffect(() => {
    // Counter-rotate by the device's own turn, by the shortest way round.
    const target = (360 - DEGREES.indexOf(held) * 90) % 360;
    let step = (((target - now.current) % 360) + 360) % 360;
    if (step > 180) step -= 360;
    now.current += step;
    angle.value = withTiming(now.current, { duration: TURN_MS });
  }, [held, angle]);
  return angle;
}

/** Turns its contents upright with the held phone; its box stays where it is, so a button keeps its place and only its icon or label rotates. */
export function Upright({ angle, children, style }: { angle: ReturnType<typeof useUprightRotation>; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}deg` }] }));
  return <Animated.View style={[style, turn]}>{children}</Animated.View>;
}
