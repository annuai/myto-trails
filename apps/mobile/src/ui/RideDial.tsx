import { useEffect, useMemo, useState } from 'react';
import { Animated, View } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import type { LucideIcon } from 'lucide-react-native';
import { pointedAt } from '@/lib/dialPick';
import { buzz } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { motion, size, space } from '@/theme/tokens';
import { Icon } from './Icon';
import { InkFill } from './InkFill';
import { useReducedMotion } from './motion';
import { Text } from './Text';
import { useAnimatedValue } from './useAnimatedValue';
import { rideDial as k } from './RideDial.tokens';

const now = () => Date.now();

/** One kind of ride on the dial, in the same tint as its card on the ride screen. */
export type DialOption = { key: string; label: string; icon: LucideIcon; tint: 'clay' | 'sage' | 'sand' | 'sky' };

/**
 * The hold on the Ride button: after a short hold the dial opens, the option the finger points at is `hover` (with a tick as it changes),
 * and letting go there picks it; letting go near where it pressed cancels. `angle` is where the pointed-at option sits, for the button's
 * arrow to turn to. A plain tap is the button's own: `consumed` tells its press to stand down when the press was a dial.
 */
export function useRideDial(options: DialOption[], onPick: (key: string) => void) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<number>();
  // When a hold's dial last closed. The button's press that follows the release stands down; one later is a plain tap. A flag cleared
  // only by that press left the next tap dead when the release never became a press (a pick that navigated away).
  const [usedAt, setUsedAt] = useState(0);
  const angles = useMemo(() => k.angles.slice(0, options.length), [options.length]);
  const gesture = useMemo(() => Gesture.Pan().runOnJS(true).activateAfterLongPress(k.holdMs)
    .onStart(() => { setUsedAt(Infinity); setOpen(true); setHover(undefined); buzz.settle(); })
    .onUpdate((e) => {
      const at = pointedAt(e.translationX, e.translationY, angles, k.dead);
      setHover((h) => { if (h !== at && at !== undefined) buzz.tick(); return at; });
    })
    // Closed before the pick navigates: once the ride screen covers the bar, the screen under it can stop rendering, and a dial left open
    // there came back with the arrow still turned and the tabs still faded.
    .onEnd((e) => { const at = pointedAt(e.translationX, e.translationY, angles, k.dead); if (at !== undefined) { buzz.confirm(); setOpen(false); setHover(undefined); onPick(options[at]!.key); } })
    .onFinalize(() => { setUsedAt((t) => (t === Infinity ? now() : t)); setOpen(false); setHover(undefined); }), [angles, options, onPick]);
  const consumed = () => now() - usedAt < k.pressGrace;
  return { gesture, open, hover, angle: hover === undefined ? undefined : angles[hover], angles, consumed };
}

/**
 * The dial itself, drawn around the Ride button's centre (place it at that point, zero-sized): each kind of ride as a pill in its own
 * gradient, springing out from the button to its place on the arc. The one pointed at grows and lifts with an ink ring.
 */
export function RideDialRing({ options, angles, hover }: { options: DialOption[]; angles: readonly number[]; hover?: number }) {
  const { c, theme } = useTheme();
  const reduced = useReducedMotion();
  const out = useAnimatedValue(reduced ? 1 : 0);
  useEffect(() => { if (!reduced) Animated.spring(out, { toValue: 1, ...motion.arrive, useNativeDriver: true }).start(); }, [out, reduced]);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0 }}>
      {options.map((o, i) => {
        const a = (angles[i]! * Math.PI) / 180;
        const on = hover === i;
        const x = Math.cos(a) * k.radius, y = Math.sin(a) * k.radius;
        return (
          <Animated.View key={o.key} style={{
            position: 'absolute', left: -k.pill.width / 2, top: -k.pill.height / 2, width: k.pill.width, height: k.pill.height, opacity: out,
            transform: [{ translateX: Animated.multiply(out, x) }, { translateY: Animated.multiply(out, y) }, { scale: on ? k.grow : k.rest }],
            borderRadius: k.pill.height / 2, backgroundColor: c.tintFill[o.tint].colors[0], ...(on && theme.recipes.card.lift ? theme.recipes.card.lift : null), shadowColor: c.glow,
          }}>
            <View style={{ flex: 1, borderRadius: k.pill.height / 2, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2], borderWidth: size.rule, borderColor: on ? c.ink : 'transparent' }}>
              <InkFill layer fill={c.tintFill[o.tint]} />
              {/* Above the fill: on the web an absolute layer paints over a sibling that is not positioned. */}
              <View style={{ zIndex: 1 }}><Icon icon={o.icon} size={k.pill.icon} tone="ink" /></View>
              <View style={{ zIndex: 1 }}><Text variant="labelMedium" numberOfLines={1}>{o.label}</Text></View>
            </View>
          </Animated.View>
        );
      })}
    </View>
  );
}
