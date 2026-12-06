// Provides the colours and the look to the whole app: light or dark, in the style the rider picked (theme/themes.ts).

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { StatusBar } from 'expo-status-bar';
import { useAppearance } from '@/store/appearance';
import { defaultTheme, themeById, type ThemeSpec } from './themes';
import type { Palette } from './tokens';

/** Light or dark. */
export type Mode = 'light' | 'dark';
type Ctx = { mode: Mode; c: Palette; theme: ThemeSpec };
const ThemeContext = createContext<Ctx>({ mode: 'light', c: defaultTheme.palettes.light, theme: defaultTheme });

/** The other mode: what a screen is drawn in when the rider has chosen inverted colours. */
export const opposite = (mode: Mode): Mode => (mode === 'dark' ? 'light' : 'dark');

/**
 * Wrap a subtree to force a mode; screens pick light (planning) or dark (riding), see docs/16 §3.
 * With inverted colours on, every mode is swapped for its opposite, so one palette per mode is all that is defined. `fixed` keeps a mode as it is, for
 * the few surfaces that are dark whatever the screen (a banner, the ride bar). `screen` also sets the phone's status bar to read on this mode.
 * `look` draws the subtree in a given theme instead of the rider's (the previews in Settings); a nested Theme without it keeps its parent's look.
 */
export function Theme({ mode, children, fixed = false, screen = false, look }: { mode: Mode; children: ReactNode; fixed?: boolean; screen?: boolean; look?: string }) {
  const inverted = useAppearance((s) => s.inverted);
  const chosen = useAppearance((s) => s.style);
  const parent = useContext(ThemeContext);
  const nested = useContext(LookSet);
  const theme = look ? themeById(look) : nested ? parent.theme : themeById(chosen);
  const shown = inverted && !fixed ? opposite(mode) : mode;
  // One object per mode and theme, so the screens under it re-render only when one of them changes.
  const value = useMemo(() => ({ mode: shown, c: theme.palettes[shown], theme }), [shown, theme]);
  return (
    <LookSet.Provider value={!!look || nested}>
      <ThemeContext.Provider value={value}>
        {screen ? <StatusBar style={shown === 'dark' ? 'light' : 'dark'} /> : null}
        {children}
      </ThemeContext.Provider>
    </LookSet.Provider>
  );
}
/** True under a `look` preview, so the Themes nested inside it keep the previewed look. */
const LookSet = createContext(false);
/** The current colours, mode and theme. */
export const useTheme = () => useContext(ThemeContext);
