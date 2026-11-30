import { type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { useLayout } from './useLayout';

import { layout, space } from '@/theme/tokens';

type Props = { left: ReactNode; right: ReactNode; ratio?: number; rightStartsWithSection?: boolean };

/**
 * Two columns side by side where there is room (landscape), one column where there is not (portrait): portrait stacks left then right, so put
 * the most important content on the left. A block never moves between columns: that would rebuild it, and the page could not turn natively.
 */
export function Columns(p: Props) {
  const { landscape } = useLayout();
  return <Pair landscape={landscape} {...p} />;
}

type PairProps = Props & { landscape: boolean };

/**
 * Two blocks that sit side by side when both fit at `layout.columnMin`, else wrap one under the other. The native layout decides this from the
 * width alone, because Android turns the screen before the app can redraw: styles picked by orientation showed the old columns for a moment,
 * and a tree picked by orientation also rebuilt every map and card inside, which took seconds. `collapsable={false}` keeps the native views in
 * place too. Only the section margin waits for the redraw.
 */
function Pair({ landscape, left, right, ratio = 1, rightStartsWithSection }: PairProps) {
  const column = (grow: number): ViewStyle => ({ flexGrow: grow, flexShrink: 1, flexBasis: layout.columnMin, minWidth: 0 });
  return (
    <View collapsable={false} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[6], alignItems: 'flex-start' }}>
      <View collapsable={false} style={column(ratio)}>{left}</View>
      <View collapsable={false} style={[column(1), rightStartsWithSection && landscape ? { marginTop: -space[8] } : null]}>{right}</View>
    </View>
  );
}
