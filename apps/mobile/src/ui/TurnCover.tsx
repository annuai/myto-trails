import { ActivityIndicator, useWindowDimensions, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { turnCover } from './turnPlace';
import { turnSpinner } from './TurnCover.tokens';

/**
 * A plain page with a spinner over a screen that Android has turned and the app has not yet redrawn. Nothing here waits for the app: the
 * native layout gives the cover a size when the screen turns (see `turnPlace`), the spinner turns on the native side, and the redraw itself
 * moves the cover out of sight again. Draw it last, over a full screen.
 */
export function TurnCover() {
  const { width, height } = useWindowDimensions();
  const { c } = useTheme();
  const at = turnCover(width, height);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" collapsable={false} style={{ position: 'absolute', ...at.strip }}>
      {/* `overflow: 'hidden'` keeps the spinner, which is placed far outside the fill, from showing while the fill has no size. */}
      <View collapsable={false} style={{ position: 'absolute', overflow: 'hidden', backgroundColor: c.paper, ...at.fill }}>
        <View style={{ position: 'absolute', width: 0, height: 0, alignItems: 'center', justifyContent: 'center', ...at.spinner }}>
          <ActivityIndicator size="large" color={c.accent} style={{ width: turnSpinner.size, height: turnSpinner.size }} />
        </View>
      </View>
    </View>
  );
}
