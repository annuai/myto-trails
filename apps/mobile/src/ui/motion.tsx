import { forwardRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { glove, motion } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { useAnimatedValue } from './useAnimatedValue';

/** Respect the system's "reduce motion" setting: animations collapse to nothing. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(Platform.OS === 'web' ? !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches : false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

/** The standard easing curve, the same as the website's. */
export const EASE = Easing.bezier(...motion.ease.standard); // the same curve as the website
/** The easing curve for things arriving. */
export const ARRIVE = Easing.bezier(...motion.ease.arrive);
/** The easing curve for things leaving. */
export const EXIT = Easing.bezier(...motion.ease.exit);

/** Fade and rise into place on mount. `delay` staggers a list. The theme sets how far it rises and whether it settles on a spring. */
export function Reveal({ children, delay = 0, distance = 14, style }: { children: ReactNode; delay?: number; distance?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const { enterDistance, springy } = useTheme().theme.motion;
  const v = useAnimatedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return v.setValue(1);
    const wait = Math.min(delay, motion.stagger.max);
    (springy
      ? Animated.spring(v, { toValue: 1, delay: wait, ...motion.arrive, useNativeDriver: true })
      : Animated.timing(v, { toValue: 1, duration: motion.duration.base, delay: wait, easing: ARRIVE, useNativeDriver: true })).start();
  }, [v, delay, reduced, springy]);
  // A spring overshoots 1 a little: the rise goes a point past its place and back, the fade simply stays full.
  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' });
  return <Animated.View style={[{ opacity, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance * enterDistance, 0] }) }] }, style]}>{children}</Animated.View>;
}

const APressable = Animated.createAnimatedComponent(Pressable);

/** A Pressable that gives a little under the finger. Same props as Pressable. */
export const ScalePressable = forwardRef<React.ComponentRef<typeof Pressable>, PressableProps & { scaleTo?: number }>(function ScalePressable({ style, onPressIn, onPressOut, scaleTo = 0.97, ...rest }, ref) {
  const reduced = useReducedMotion();
  const { pressDepth, pressBounce } = useTheme().theme.motion;
  const scale = useAnimatedValue(1);
  const [pressed, setPressed] = useState(false);
  // The theme presses deeper and lets go with a little bounce; going down never bounces, so the finger feels it land.
  const to = (value: number) => { if (!reduced) Animated.spring(scale, { toValue: value, speed: 50, bounciness: value < 1 ? 0 : pressBounce, useNativeDriver: true }).start(); };
  const depth = 1 - (1 - scaleTo) * pressDepth;
  // Animated components cannot take a style function, so the pressed state is tracked here and the style resolved by hand.
  const resolved = typeof style === 'function' ? style({ pressed, hovered: false } as never) : style;
  return (
    <APressable
      ref={ref}
      {...glove}
      {...rest}
      onPressIn={(e) => { setPressed(true); to(depth); onPressIn?.(e); }}
      onPressOut={(e) => { setPressed(false); to(1); onPressOut?.(e); }}
      style={[resolved, { transform: [{ scale }] }] as never}
    />
  );
});
