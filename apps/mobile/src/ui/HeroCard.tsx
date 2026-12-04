import { useEffect, type ReactNode } from 'react';
import { Animated, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { skyAt } from '@/theme/themes';
import { Card } from './Card';
import { InkFill } from './InkFill';
import { EASE } from './motion';
import { Text } from './Text';

import { space, radius, scrim } from '@/theme/tokens';
import { heroCard } from './HeroCard.tokens';
import { useAnimatedValue } from './useAnimatedValue';
/**
 * The sky fill a headline card wears in themes that have one (undefined in Survey). Every headline card of a page uses it, or a card
 * built by hand (the next trip) sits flat beside a hero that glows.
 */
export function useHeroFill() {
  const { c, theme } = useTheme();
  // The hour is read when the card draws; a card left open across dusk catches up on its next render, which is soon enough for a backdrop.
  return theme.recipes.hero.sky ? { colors: c.sky[skyAt(new Date().getHours())], start: { x: 0, y: 0 }, end: { x: 0.6, y: 1 } } : undefined;
}

/** One big decision per screen: eyebrow, headline, then whatever supports it. */
export function HeroCard({ eyebrow, title, children, action }: { eyebrow: string; title: string; children?: ReactNode; /** A control pinned to the top right, such as a menu button. */ action?: ReactNode }) {
  const fill = useHeroFill();
  return (
    <Card fill={fill} style={{ padding: space[6], gap: space[4] }}>
      {action ? <View style={{ position: 'absolute', top: space[3], right: space[3], zIndex: 1 }}>{action}</View> : null}
      <View style={{ gap: space[2], paddingRight: action ? heroCard.actionRoom : 0 }}>
        <Text variant="label" tone="muted">{eyebrow}</Text>
        <Text variant="hero">{title}</Text>
      </View>
      {children}
    </Card>
  );
}

/** A bar that fills to `value` of `max`, with an accessibility label. */
export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const { c, theme } = useTheme();
  const pct = max ? Math.min(1, value / max) : 0;
  const w = useAnimatedValue(0);
  useEffect(() => { Animated.timing(w, { toValue: pct, duration: 500, easing: EASE, useNativeDriver: false }).start(); }, [pct, w]);
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max, now: value }} style={{ height: heroCard.track, borderRadius: radius.chip, backgroundColor: scrim.track, overflow: 'hidden' }}>
      <Animated.View style={{ width: w.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }), height: '100%', borderRadius: radius.chip }}><InkFill layer fill={theme.recipes.progress.fill === 'accent' ? c.accentFill : undefined} style={{ borderRadius: radius.chip }} /></Animated.View>
    </View>
  );
}
