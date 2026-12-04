// The app's looks ("styles" in Settings). A theme is a palette for each mode plus how its components are drawn; the geometry (space,
// size, radius) is shared by every theme on purpose, so any style still has Myto's rhythm and touch targets (docs/design-tokens.md,
// "Themes"). Themes are constants built once when this file loads: switching costs nothing but a re-render.
import type { TextStyle } from 'react-native';
import { contourDark, contourLight } from '@moto-trails/tokens/contour';
import { dark, font, light, radius, size, type, type Palette, type TypeVariant } from './tokens';

/** A shadow without its colour: the colour is the palette's `glow`, so a theme can turn grey shadows into coloured light. */
export type Lift = { shadowOpacity: number; shadowRadius: number; shadowOffset: { width: number; height: number }; elevation?: number };

export type ThemeSpec = {
  /** Stored in the rider's settings: never rename one that has shipped. */
  id: string;
  /** Shown in Settings. */
  name: string;
  blurb: string;
  palettes: { light: Palette; dark: Palette };
  /** Every text style. Sizes may grow for display text; body and label stay put so reading and touch layouts do not move. */
  type: Record<TypeVariant, TextStyle>;
  motion: {
    /** How much deeper than asked a press goes (1 is as asked), and the spring's overshoot as it lets go (0 is none). */
    pressDepth: number; pressBounce: number;
    /** How far a page rises as it arrives, as a multiple of the asked distance; `springy` lets arrivals and sliding indicators settle on a spring. */
    enterDistance: number; springy: boolean;
    /** Each top-level block of a page arrives a moment after the one above it. */
    stagger: boolean;
  };
  recipes: {
    button: { radius: number; sheen: boolean; lift: Lift | null; haptic: boolean };
    /** Every raised surface (`Surface`): a lit top edge, a lift off the page, and a soft well behind the icon of a tinted card. */
    card: { rim: boolean; lift: Lift | null; well: boolean };
    /** The hero card's fill: a sky that follows the time of day, or the plain card. */
    hero: { sky: boolean };
    title: { mark: boolean };
    page: { contour: boolean };
    tabBar: { indicator: 'fade' | 'slide' };
    /**
     * The logo and bell bar once it floats as a pill over the page: its shadow at full float, and whether a hairline edge (lit on top)
     * outlines it, so it never melts into a card scrolling under it.
     */
    header: { lift: Lift; edge: boolean };
    /** What a progress bar fills with: the ink, or the accent. */
    progress: { fill: 'ink' | 'accent' };
  };
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };
const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function merge<T>(base: T, patch: DeepPartial<T>): T {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === undefined) continue;
    out[k] = isPlain(v) && isPlain(out[k]) ? merge(out[k], v as never) : v;
  }
  return out as T;
}

/** A new theme from an existing one: change only what differs. Arrays and palettes given whole replace the base's. */
export const extendTheme = (base: ThemeSpec, patch: DeepPartial<ThemeSpec> & Pick<ThemeSpec, 'id' | 'name' | 'blurb'>): ThemeSpec => merge(base, patch);

/** The original look: quiet, flat, editorial. What the app drew before themes existed, with the page's blue tint warmed to a hint of the brand red. */
export const survey: ThemeSpec = {
  id: 'survey',
  name: 'Survey',
  blurb: 'Quiet and flat, like a well-kept map. The original look.',
  palettes: { light, dark },
  type,
  motion: { pressDepth: 1, pressBounce: 0, enterDistance: 1, springy: false, stagger: false },
  recipes: {
    button: { radius: radius.control, sheen: false, lift: null, haptic: false },
    card: { rim: false, lift: null, well: false },
    hero: { sky: false },
    title: { mark: false },
    page: { contour: false },
    tabBar: { indicator: 'fade' },
    header: { lift: { shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 4 } }, edge: true },
    progress: { fill: 'ink' },
  },
};

/** The expressive look: light, depth and movement over the same paper, ink and survey blue. */
export const contour: ThemeSpec = extendTheme(survey, {
  id: 'contour',
  name: 'Contour',
  blurb: 'Gradients, glow and springy motion, with contour lines and a sky that follows the time of day.',
  palettes: { light: contourLight, dark: contourDark },
  type: {
    hero: { fontFamily: font.display, fontSize: 30, lineHeight: 38, letterSpacing: -0.4 },
    title: { fontFamily: font.display, fontSize: 27, lineHeight: 35, letterSpacing: -0.3 },
    section: { fontFamily: font.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
    dataLarge: { fontFamily: font.monoMedium, fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  },
  motion: { pressDepth: 1.6, pressBounce: 8, enterDistance: 1.7, springy: true, stagger: true },
  recipes: {
    // Pill buttons with a lit top and a soft glow in the button's own colour.
    button: { radius: size.button / 2, sheen: true, lift: { shadowOpacity: 0.28, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 }, haptic: true },
    card: { rim: true, lift: { shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 2 }, well: true },
    // The sky only: contour lines live on the page's top, one terrain, never a second set on a card.
    hero: { sky: true },
    title: { mark: true },
    page: { contour: true },
    tabBar: { indicator: 'slide' },
    header: { lift: { shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 6 }, edge: true },
    progress: { fill: 'accent' },
  },
});

/** Every theme the rider can pick, in the order Settings lists them. Adding a theme is one `extendTheme` call and one entry here. */
export const themes = [contour, survey] as const;
export type ThemeId = (typeof themes)[number]['id'];
/** The look a new rider gets, and anyone whose stored pick no longer exists. Riders are not asked at the start: Settings > Others > Style changes it. */
export const defaultTheme: ThemeSpec = contour;
/** The theme with this id, or the default for an id that no longer exists (a theme removed after a rider picked it). */
export const themeById = (id: string | undefined): ThemeSpec => themes.find((t) => t.id === id) ?? defaultTheme;

/** Which sky a hero card shows at this hour (0 to 23). */
export function skyAt(hour: number): keyof Palette['sky'] {
  if (hour >= 5 && hour < 9) return 'dawn';
  if (hour >= 9 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}
