import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Compass, MapPin, Motorbike, Route, Shuffle, User, Users, type LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { buzz } from '@/lib/haptics';
import { useChrome } from '@/store/chrome';
import { fixed, space, layout, motion, radius, shadow, opacity } from '@/theme/tokens';
import { useLayout } from './useLayout';
import { useTheme } from '@/theme/ThemeProvider';
import { Icon } from './Icon';
import { RideArrow } from './RideArrow';
import { GestureDetector } from 'react-native-gesture-handler';
import { withAlpha } from '@/theme/color';
import { RideDialRing, useRideDial, type DialOption } from './RideDial';
import { rideDial } from './RideDial.tokens';
import { Text } from './Text';
import { InkFill } from './InkFill';
import { EASE, ScalePressable, useReducedMotion } from './motion';
import { tabBarFade } from './tabBarFade';
import { tabBar } from './TabBar.tokens';
import { useAnimatedValue } from './useAnimatedValue';

const items: Record<string, { label: string; icon: LucideIcon }> = {
  index: { label: 'Dash', icon: Motorbike }, trails: { label: 'Trails', icon: Route }, clubs: { label: 'Clubs', icon: Users }, you: { label: 'You', icon: User },
};

type BottomTabBarProps = { state: { index: number; routes: { key: string; name: string }[] }; navigateToTab: (routeKey: string) => void };

/** What a hold on the Ride button offers; each opens the ride screen with that choice made (`pick`). */
const RIDE_TYPES: DialOption[] = [{ key: 'place', label: 'Destination', icon: MapPin, tint: 'sage' }, { key: 'lost', label: 'Get lost', icon: Shuffle, tint: 'clay' }, { key: 'free', label: 'Roam free', icon: Compass, tint: 'sand' }];

/** Four tabs and a raised Ride button (docs/16 §2). Holding the Ride button opens a dial to pick the kind of ride (`RideDial`). */
export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const { c, theme } = useTheme();
  const slide = theme.recipes.tabBar.indicator === 'slide';
  const [barWidth, setBarWidth] = useState(0);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { landscape } = useLayout();
  const sheetOpen = useChrome((s) => s.sheets > 0);
  const h = landscape ? tabBar.heightLandscape : tabBar.height;
  const order = ['index', 'trails', 'REC', 'clubs', 'you'];
  const active = state.routes[state.index]?.name;
  // Same shape as the website's top nav: a white, fully rounded bar floating clear of the edges with a soft shadow.
  // Faded out near the end of a page: no longer catches touches once it is almost gone.
  const [touchable, setTouchable] = useState(true);
  useEffect(() => {
    const id = tabBarFade.addListener(({ value }) => setTouchable(value > 0.15));
    return () => tabBarFade.removeListener(id);
  }, []);
  const bar = c.bar;
  // While the dial is open the bar steps back (its surface and the other tabs fade) so the Ride button and the dial are all there is.
  const hide = useAnimatedValue(0);
  const show = hide.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  // The Ride button's arrow turns to the option the finger points at, and back to straight up when it points at none.
  const turn = useAnimatedValue(0);
  // A pick puts the bar back at once, before the ride screen opens: an animation back started as the screen is covered could stall
  // there, and coming back showed the arrow still turned and the tabs faded and dead.
  const onPick = useCallback((pick: string) => {
    hide.stopAnimation(); hide.setValue(0); turn.stopAnimation(); turn.setValue(0);
    router.push({ pathname: '/ride', params: { pick } });
  }, [router, hide, turn]);
  const dial = useRideDial(RIDE_TYPES, onPick);
  useEffect(() => { Animated.timing(hide, { toValue: dial.open ? 1 : 0, duration: motion.duration.quick, easing: EASE, useNativeDriver: true }).start(); }, [dial.open, hide]);
  useEffect(() => { Animated.spring(turn, { toValue: dial.angle === undefined ? 0 : dial.angle + 90, ...motion.arrive, useNativeDriver: true }).start(); }, [dial.angle, turn]);
  // The dial is drawn around the Ride button's centre.
  const centre = (landscape ? tabBar.recordLandscape : tabBar.record) / 2;
  if (sheetOpen) return null;
  return (
    <Animated.View pointerEvents={touchable ? 'box-none' : 'none'} style={{ opacity: tabBarFade, position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingLeft: Math.max(16, insets.left), paddingRight: Math.max(16, insets.right), paddingBottom: Math.max(insets.bottom, landscape ? 6 : 12) + (landscape ? 2 : 4) }}>
      {/* Behind the dial: the page fades to its own colour, solid from halfway down, so the dial reads over any card. */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: rideDial.backdrop, opacity: hide }}>
        <InkFill layer fill={{ colors: [withAlpha(c.paper, 0), withAlpha(c.paper, rideDial.veil), withAlpha(c.paper, rideDial.veil)], start: { x: 0, y: 0 }, end: { x: 0, y: 1 } }} />
      </Animated.View>
      <View onLayout={slide ? (e) => setBarWidth(e.nativeEvent.layout.width) : undefined} style={{ height: h, width: '100%', maxWidth: landscape ? layout.wideMax : layout.barMax, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space[2] }}>
      {/* The bar's surface is its own layer, so it can fade away while the dial is open and leave the Ride button standing. */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: h / 2, backgroundColor: bar, ...shadow.bar, shadowColor: c.glow, opacity: show }}>
        {slide ? <Slider index={order.indexOf(active ?? '')} count={order.length} width={barWidth} barHeight={h} height={h - 12} /> : null}
      </Animated.View>
      {order.map((name) => {
        if (name === 'REC') {
          return (
            // Above the tabs beside it, so the dial a hold opens is not painted under Clubs and You.
            <View key={name} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', zIndex: tabBar.dialLayer }}>
              <GestureDetector gesture={dial.gesture}>
              <View collapsable={false} style={{ marginTop: landscape ? tabBar.liftLandscape : tabBar.lift }}>
              <ScalePressable scaleTo={0.92} accessibilityRole="button" accessibilityLabel="Ride" accessibilityHint="Hold to choose a destination, get lost or roam free" onPress={() => { if (!dial.consumed()) router.push('/ride'); }}
                style={({ pressed }) => ({ width: landscape ? tabBar.recordLandscape : tabBar.record, height: landscape ? tabBar.recordLandscape : tabBar.record, borderRadius: radius.chip, backgroundColor: c.record, alignItems: 'center', justifyContent: 'center', borderWidth: tabBar.ring, borderColor: bar, opacity: pressed ? opacity.pressed : 1, ...shadow.record, shadowColor: c.recordFill.colors.length > 1 ? c.recordFill.colors[0] : fixed.shadow, ...(c.recordFill.colors.length > 1 ? tabBar.recordGlow : null) })}>
                {/* Inside the ring: the fill is clipped to the button's circle less its bar-coloured edge. */}
                {c.recordFill.colors.length > 1 ? <InkFill layer fill={c.recordFill} style={{ borderRadius: radius.chip }} /> : null}
                {/* In a View: on the web a bare drawing is not positioned, so the fill layer would paint over it. */}
                <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] }) }] }}><RideArrow size={tabBar.mark} color={fixed.white} /></Animated.View>
              </ScalePressable>
              {dial.open ? <View pointerEvents="none" style={{ position: 'absolute', left: centre, top: centre }}><RideDialRing options={RIDE_TYPES} angles={dial.angles} hover={dial.hover} /></View> : null}
              </View>
              </GestureDetector>
              <Animated.View style={{ opacity: show }}><Text variant="caption" style={{ marginTop: space.half, fontFamily: 'Geist_500Medium' }}>Ride</Text></Animated.View>
            </View>
          );
        }
        const it = items[name]; const on = active === name;
        return (
          <Animated.View key={name} style={{ flex: 1, height: h - 12, opacity: show }}>
          <ScalePressable scaleTo={0.92} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={it.label} onPress={() => { if (!on) buzz.tick(); navigateToTab(state.routes.find((r) => r.name === name)?.key ?? name); }} style={{ flex: 1, height: h - 12, alignItems: 'center', justifyContent: 'center', gap: landscape ? space.half : space[1], borderRadius: (h - 12) / 2 }}>
            {slide ? null : <Highlight on={on} color={c.paper} radius={(h - 12) / 2} />}
            <View style={{ position: 'relative', zIndex: 1, alignItems: 'center', gap: landscape ? space.half : space[1] }}>
              <Icon icon={it.icon} size={24} tone={on ? (slide ? 'onInk' : 'ink') : 'muted'} strokeWidth={on ? 2.25 : 1.75} />
              <Text variant="caption" tone="ink" style={{ fontFamily: 'Geist_500Medium', color: on ? (slide ? c.onInk : c.ink) : c.tabLabel }}>{it.label}</Text>
            </View>
          </ScalePressable>
          </Animated.View>
        );
      })}
      </View>
    </Animated.View>
  );
}

/**
 * The sliding indicator of themes that ask for one (`tabBar.indicator: 'slide'`): one ink pill under the current tab that springs to the
 * next, stretching a little on the way like a drop of ink, and gone on the Ride slot (a pushed screen covers the bar there anyway).
 */
function Slider({ index, count, width, barHeight, height }: { index: number; count: number; width: number; barHeight: number; height: number }) {
  const reduced = useReducedMotion();
  const slot = (width - space[2] * 2) / count;
  const x = useAnimatedValue(0);
  const stretch = useAnimatedValue(1);
  const placed = useRef(false);
  const target = space[2] + Math.max(0, index) * slot;
  useEffect(() => {
    if (width <= 0) return;
    if (reduced || !placed.current) { x.setValue(target); placed.current = true; return; }
    Animated.parallel([
      Animated.spring(x, { toValue: target, ...motion.arrive, useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: tabBar.stretch, duration: motion.duration.quick, easing: EASE, useNativeDriver: true }),
        Animated.spring(stretch, { toValue: 1, ...motion.arrive, useNativeDriver: true }),
      ]),
    ]).start();
  }, [target, width, reduced, x, stretch]);
  if (width <= 0 || index < 0) return null;
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: (barHeight - height) / 2, width: slot, height, borderRadius: height / 2, transform: [{ translateX: x }, { scaleX: stretch }] }}>
      <InkFill layer style={{ borderRadius: height / 2 }} />
    </Animated.View>
  );
}

/** The soft pill behind the current tab fades in and out as the tab changes. */
function Highlight({ on, color, radius }: { on: boolean; color: string; radius: number }) {
  const v = useAnimatedValue(on ? 1 : 0);
  useEffect(() => { Animated.timing(v, { toValue: on ? 1 : 0, duration: motion.duration.base, easing: EASE, useNativeDriver: true }).start(); }, [on, v]);
  return <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius, backgroundColor: color, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }} />;
}
