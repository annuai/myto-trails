// A short list whose rows are dragged into a new order by a handle.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, View, type LayoutChangeEvent } from 'react-native';
import { GripVertical } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { buzz } from '@/lib/haptics';
import { useLatest } from '@/lib/useLatest';
import { shadow } from '@/theme/tokens';
import { Icon } from './Icon';
import { useReducedMotion } from './motion';
import { sortable } from './SortableList.tokens';
import { actionTarget, clampDrag, reorderActions, shiftFor, slotOffset, targetIndex } from './sortableMath';

/** The drag in progress. `order` is the list it began on: rows drawn for any other order ignore it. */
type Drag = { order: string; from: number; to: number; /** Let go, and sliding into place. */ settling: boolean } | null;

type Shared = {
  drag: SharedValue<Drag>;
  dy: SharedValue<number>;
  /** Measured row heights by key. */
  sizes: SharedValue<Record<string, number>>;
};

// Plain functions, so a worklet can send them back to the JavaScript thread.
const tick = () => buzz.tick();

type RowProps = Shared & {
  id: string; name: string; index: number; keys: string[]; order: string; reduced: boolean; children: ReactNode;
  onLift: () => void; onDrop: (from: number, to: number, order: string) => void; onStep: (from: number, to: number) => void;
};

function Row({ id, name, index, keys, order, reduced, children, onLift, onDrop, onStep, drag, dy, sizes }: RowProps) {
  const gesture = useMemo(() => Gesture.Pan()
    // The long press is what keeps this off the scroll view's toes: a swipe moves first, fails this, and scrolls.
    .activateAfterLongPress(sortable.holdMs)
    .onStart(() => {
      'worklet';
      if (drag.get()) return; // another row is still settling
      dy.set(0);
      drag.set({ order, from: index, to: index, settling: false });
      scheduleOnRN(onLift);
    })
    .onUpdate((e) => {
      'worklet';
      const d = drag.get();
      if (!d || d.settling || d.from !== index || d.order !== order) return;
      const heights = keys.map((k) => sizes.get()[k] ?? 0);
      const y = clampDrag(e.translationY, heights, index, sortable.gap);
      dy.set(y);
      const to = targetIndex(y, heights, index, sortable.gap);
      if (to === d.to) return;
      drag.set({ ...d, to });
      scheduleOnRN(tick);
    })
    .onFinalize((_e, success) => {
      'worklet';
      const d = drag.get();
      if (!d || d.settling || d.from !== index || d.order !== order) return;
      // A cancelled drag (a call, another gesture) goes back where it was.
      const to = success ? d.to : d.from;
      drag.set({ ...d, to, settling: true });
      const at = slotOffset(index, to, keys.map((k) => sizes.get()[k] ?? 0), sortable.gap);
      if (reduced) { dy.set(at); scheduleOnRN(onDrop, index, to, order); return; }
      dy.set(withSpring(at, sortable.spring, () => { 'worklet'; scheduleOnRN(onDrop, index, to, order); }));
    }), [drag, dy, sizes, order, keys, index, reduced, onLift, onDrop]);

  const moving = useAnimatedStyle(() => {
    const d = drag.get();
    // Also the state just after a drop, once the rows are drawn in their new order: no offset, so nothing jumps twice.
    if (!d || d.order !== order) return { transform: [{ translateY: 0 }, { scale: 1 }], zIndex: 0, shadowOpacity: 0, elevation: 0 };
    if (d.from === index) return { transform: [{ translateY: dy.get() }, { scale: reduced ? 1 : sortable.liftScale }], zIndex: 1, shadowOpacity: shadow.lift.shadowOpacity, elevation: shadow.lift.elevation };
    const shift = shiftFor(index, d.from, d.to, keys.map((k) => sizes.get()[k] ?? 0), sortable.gap);
    return { transform: [{ translateY: reduced ? shift : withTiming(shift, { duration: sortable.shiftMs }) }, { scale: 1 }], zIndex: 0, shadowOpacity: 0, elevation: 0 };
  }, [order, keys, index, reduced]);

  const measure = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (sizes.get()[id] !== h) sizes.set({ ...sizes.get(), [id]: h });
  };

  return (
    <Animated.View onLayout={measure} style={[{ flexDirection: 'row', alignItems: 'center', shadowColor: shadow.lift.shadowColor, shadowRadius: shadow.lift.shadowRadius, shadowOffset: shadow.lift.shadowOffset }, moving]}>
      <View style={{ flex: 1 }}>{children}</View>
      <GestureDetector gesture={gesture}>
        {/* The handle alone is the accessible element, so the row's own buttons stay reachable. Its actions are the way to re-order without dragging. */}
        <View
          collapsable={false}
          accessible accessibilityRole="button" accessibilityLabel={`Reorder ${name}`} accessibilityHint="Press and hold, then drag"
          accessibilityValue={{ text: `${index + 1} of ${keys.length}` }}
          accessibilityActions={reorderActions(name, index, keys.length)}
          onAccessibilityAction={(e) => { const to = actionTarget(e.nativeEvent.actionName, index, keys.length); if (to !== null) onStep(index, to); }}
          style={{ width: sortable.handle, height: sortable.handle, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon icon={GripVertical} size={22} tone="muted" />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

type Props<T> = {
  items: T[];
  keyOf: (item: T) => string;
  /** What a screen reader calls the row, as in "Move Coorg up". */
  nameOf: (item: T) => string;
  renderRow: (item: T, index: number) => ReactNode;
  /** Move the item at `from` to `to`. The list shows the new order once `items` changes. */
  onReorder: (from: number, to: number) => void;
  /** True while a row is held. Inside a Sheet, pass `scrollEnabled={!dragging}` so the drag cannot scroll it. */
  onDragChange?: (dragging: boolean) => void;
};

/**
 * Rows re-ordered by holding the handle and dragging, or by the handle's "Move up" and "Move down" actions. Each step is felt.
 * It sizes to its rows and sits inside the page's own scroll view; it does not scroll the page when a row reaches the edge, so it is for
 * lists of about a screen.
 */
export function SortableList<T>({ items, keyOf, nameOf, renderRow, onReorder, onDragChange }: Props<T>) {
  const reduced = useReducedMotion();
  const drag = useSharedValue<Drag>(null);
  const dy = useSharedValue(0);
  const sizes = useSharedValue<Record<string, number>>({});
  const order = items.map(keyOf).join('\n');
  const keys = useMemo(() => (order ? order.split('\n') : []), [order]);
  const [drops, setDrops] = useState(0);
  const held = useRef(false);
  const hold = useLatest((on: boolean) => { if (held.current === on) return; held.current = on; onDragChange?.(on); });
  const step = useLatest((from: number, to: number) => {
    const item = items[from];
    if (item === undefined) return;
    onReorder(from, to);
    AccessibilityInfo.announceForAccessibility(`${nameOf(item)} moved to ${to + 1} of ${items.length}`);
  });
  const lift = useLatest(() => { hold(true); buzz.settle(); });
  const drop = useLatest((from: number, to: number, startedOn: string) => {
    // The list changed under the finger (a sync, a removal): the indices no longer mean what the rider saw.
    if (from !== to && startedOn === order) step(from, to);
    hold(false);
    setDrops((n) => n + 1);
  });
  // Clears the drag after the new order is drawn (or the same one, if the parent refused the move), and lets the page scroll again
  // if the list changed mid-drag, when no drop will come.
  useLayoutEffect(() => {
    drag.set(null);
    dy.set(0);
    hold(false);
  }, [order, drops, drag, dy, hold]);
  // A sheet closed mid-drag must not be left unable to scroll.
  useEffect(() => () => hold(false), [hold]);
  return (
    <View style={{ gap: sortable.gap }}>
      {items.map((item, i) => (
        <Row key={keys[i]} id={keys[i]!} name={nameOf(item)} index={i} keys={keys} order={order} reduced={reduced} drag={drag} dy={dy} sizes={sizes} onLift={lift} onDrop={drop} onStep={step}>
          {renderRow(item, i)}
        </Row>
      ))}
    </View>
  );
}
