// Settings > Others > Style: pick the app's look. Each choice is drawn in its own theme, so the rider sees the real thing before picking.

import { View } from 'react-native';
import { Check, Compass, Mountain } from 'lucide-react-native';
import { buzz } from '@/lib/haptics';
import { useAppearance } from '@/store/appearance';
import { Theme, useTheme } from '@/theme/ThemeProvider';
import { themes, type ThemeSpec } from '@/theme/themes';
import { radius, size, space } from '@/theme/tokens';
import { Button } from '@/ui/Button';
import { ChoiceChip, StatusChip } from '@/ui/Chip';
import { BackHeader, PageTitle } from '@/ui/Header';
import { HeroCard, ProgressBar } from '@/ui/HeroCard';
import { Icon } from '@/ui/Icon';
import { InkFill } from '@/ui/InkFill';
import { ScalePressable } from '@/ui/motion';
import { Screen } from '@/ui/Screen';
import { Text } from '@/ui/Text';
import { stylePicker } from '@/features/stylePicker.tokens';

export default function StylePicker() {
  const chosen = useAppearance((s) => s.style);
  const { mode } = useTheme();
  return (
    <Screen>
      <BackHeader title="Others" />
      <PageTitle sub="Changes how the app looks and moves. Light, dark and inverted colours work with every style.">Style</PageTitle>
      <View style={{ gap: space[6] }}>
        {themes.map((t) => (
          <Choice key={t.id} theme={t} selected={t.id === chosen} mode={mode} onPick={() => { if (t.id !== chosen) { buzz.confirm(); useAppearance.getState().setStyle(t.id); } }} />
        ))}
      </View>
    </Screen>
  );
}

/** One style: its name and a line about it, then a small working sample of the app drawn in that style. */
function Choice({ theme, selected, mode, onPick }: { theme: ThemeSpec; selected: boolean; mode: 'light' | 'dark'; onPick: () => void }) {
  return (
    <ScalePressable scaleTo={0.985} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={`${theme.name}. ${theme.blurb}`} onPress={onPick} style={{ gap: space[3] }}>
      <Header theme={theme} selected={selected} />
      {/* The sample is a picture of the style, not controls: touches go to the choice as a whole. */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Theme mode={mode} look={theme.id}>
          <Sample />
        </Theme>
      </View>
    </ScalePressable>
  );
}

function Header({ theme, selected }: { theme: ThemeSpec; selected: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
      <View style={{ flex: 1, gap: space.half }}>
        <Text variant="section">{theme.name}</Text>
        <Text variant="label" tone="muted">{theme.blurb}</Text>
      </View>
      <View style={{ width: size.chip, height: size.chip, borderRadius: radius.chip, alignItems: 'center', justifyContent: 'center', borderWidth: size.rule, borderColor: selected ? c.accent : c.edge, backgroundColor: selected ? c.accent : undefined }}>
        {selected ? <Icon icon={Check} size={stylePicker.tick} color={c.accentInk} strokeWidth={3} /> : null}
      </View>
    </View>
  );
}

/** A hero card with its progress, the main button, chips and the palette's fills, as the Dash would draw them. */
function Sample() {
  const { c } = useTheme();
  return (
    <View style={{ gap: space[3], padding: space[3], borderRadius: radius.sheet, overflow: 'hidden' }}>
      <InkFill layer fill={{ colors: c.gradient, start: { x: 0.1, y: 0 }, end: { x: 0.9, y: 1 } }} style={{ borderRadius: radius.sheet }} />
      <HeroCard eyebrow="Next ride · Saturday" title="Coorg loop">
        <ProgressBar value={7} max={10} label="Ready, 7 of 10" />
        <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
          <StatusChip status="good" label="Open" />
          <ChoiceChip label="Twisty" selected icon={Mountain} />
          <ChoiceChip label="Scenic" icon={Compass} />
        </View>
        <Button label="Start ride" arrow />
      </HeroCard>
      <View style={{ flexDirection: 'row', gap: space[2], alignSelf: 'center' }}>
        {[c.inkFill, c.accentFill, c.recordFill, c.nightFill].map((f, i) => (
          <InkFill key={i} fill={f} style={{ width: stylePicker.swatch, height: stylePicker.swatch, borderRadius: radius.chip }} />
        ))}
      </View>
    </View>
  );
}
