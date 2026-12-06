// Colours for the phone app, kept here with the rest of the tokens (apps/ may not contain hex values: npm run check:colors).
// Light values mirror trails.css and tokens.css; the dark palette and the app-only values follow docs/16 §3.
// TODO: generate this file from the CSS so the two cannot drift (docs/16 §7).
/**
 * What the app paints wherever it used to paint plain ink as a background: the primary button, a selected chip, the sliding tab
 * indicator, a solid badge, a ticked checkbox, a picked date, the progress bar, the ride bar and the dark cards.
 * One colour is a plain fill; two or more are a linear gradient from `start` to `end` (0 to 1 of the shape's width and height),
 * spread evenly. Change the colours here, or leave one, and every such surface follows (docs/design-tokens.md, "Ink fill").
 */
export type InkFill = { colors: readonly string[]; start: { x: number; y: number }; end: { x: number; y: number } };

/** Near-black with a deep blue-teal glow drifting down to the right, then back to near-black. Text on it is `onInk` (white): 7:1 or more on every stop. */
/** The soft blue-teal glow: near-black drifting to deep teal and back. Not in use right now; to bring it back, point `inkFillBlack` at these colours. */
export const inkFillGlow: InkFill = { colors: ["#0b0d12", "#0f1d28", "#12303f", "#0b0d12"], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };
/** The black fill in use: one colour, so every ink background is a plain solid. */
export const inkFillBlack: InkFill = { colors: ["#13161c"], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };
/** The dark theme's ink fill. The dark theme flips ink to cream, so its selected chips are cream: the same drift, from warm paper to a cool pale teal. Text on it is `onInk` (near-black). */
export const inkFillCream: InkFill = { colors: ["#f2ede8", "#e6eeee", "#d3e6ec", "#f2ede8"], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };
/** The colour for places that cannot show a gradient (a map pin's icon, behind a full-screen photo, a share image's backing). Keep it the first colour of `inkFillBlack`. */
export const inkSolid = "#13161c";

/** Every colour the phone app uses, by role (surface, text, border, status). */
export type Palette = {
  paper: string; card: string; raised: string;
  /** The fill of a text box that sits on a card (the card colour would vanish into it). */
  field: string; ink: string; muted: string; line: string;
  accent: string; accentInk: string; accentSubtle: string;
  good: string; caution: string; stop: string; unknown: string;
  onInk: string;
  /** Small labels of a floating bar that are not selected (the bottom tab bar's names): `muted`, darker on light and lighter on dark, 7:1 or more on the bar. */
  tabLabel: string;
  /** The resting outline of a text box: 3:1 or more against paper, card and field (WCAG 1.4.11). `line` is only for dividers. */
  edge: string;
  /** The ink as a surface: see `InkFill`. Text and icons on it are `onInk`. */
  inkFill: InkFill;
  /** The Record button. */
  record: string;
  /** The four backgrounds of the Dash action cards, one per kind of card: the light tints on light, deep muted versions on dark. `ink` and `tabLabel` read on every one (4.5:1 or more). */
  cardTint: { clay: string; sage: string; sand: string; sky: string };
  /** The floating bars (bottom nav, header pill): white on light, the card colour on dark. */
  bar: string;
  /** The Myto logo. */
  logo: string;
  /**
   * One colour for each rider of a group ride, so a rider is the same colour on the map and in the list. Muted, earthy hues in the
   * Survey-sheet register, kept away from the accent blue and from the green, amber and red of status. Each reads as text (4.8:1 or
   * more) on the paper and raised colours of its theme; the light set also reads on the white label chips of the map.
   * Neighbouring entries differ in hue, so riders who sort next to each other are easy to tell apart. More riders than colours wrap round.
   */
  riders: readonly string[];
  /** Page background: the paper colour in the middle, a touch lighter at the top, a warm hint of the brand red at the bottom (never blue). */
  gradient: readonly [string, string, string];
  /** The accent as a surface (an accent button, a progress bar in the accent): text on it is `accentInk`. One colour is a plain fill. */
  accentFill: InkFill;
  /** The Record button as a surface. Its white arrow needs 3:1 on every stop. */
  recordFill: InkFill;
  /** Surfaces that are dark in both modes (the action banner, the ride bar). Dark-palette text reads on every stop. */
  nightFill: InkFill;
  /** The hero card's fill by time of day (`skyAt` in the app). Text tones read on every stop (4.5:1); one colour is a plain card. */
  sky: { dawn: readonly string[]; day: readonly string[]; dusk: readonly string[]; night: readonly string[] };
  /** The tint of shadows: black for a plain shadow, a colour for a glow. */
  glow: string;
  /** A light top edge on raised surfaces (cards, soft buttons), as if lit from above. Equal to `card` where a theme has none. */
  rim: string;
  /** The light across the top of a filled button, from its top edge to clear (`sheen` in a theme's button recipe). */
  sheen: readonly [string, string];
  /** The topographic contour lines drawn over the top of a page (decoration only). Fully clear where a theme has none. */
  contour: string;
  /** The action cards' tints as surfaces (`cardTint`, lit from the top left in Contour). `ink` and `tintMuted` read on every stop (4.5:1). */
  tintFill: { clay: InkFill; sage: InkFill; sand: InkFill; sky: InkFill };
  /** The quieter text on an action card (its detail line): 4.5:1 or more on every stop of every `tintFill`. Survey's is `tabLabel`. */
  tintMuted: string;
  /** A soft well behind an icon on a tinted or lit surface (the action cards' icons). Fully clear where a theme has none. */
  well: string;
  /** The live ride screen's big controls (Pause, Waypoint, Report, Group): `raised` in Survey, lit warm from the top left in Contour. `ink` reads on every stop (7:1). */
  controlFill: InkFill;
  /** The cards over the live ride map (the turn card, the numbers): `card` in Survey, a warm glow fading to `card` in Contour. Text tones read on every stop (4.5:1). */
  hudFill: InkFill;
};

/** The roles the Survey look leaves plain: solid fills, a card-coloured sky, black shadows, no rim and no contour lines. */
const plain = (p: { accent: string; record: string; card: string; raised: string; cardTint: Palette["cardTint"] }) => ({
  accentFill: { colors: [p.accent], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
  recordFill: { colors: [p.record], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
  nightFill: inkFillBlack,
  sky: { dawn: [p.card], day: [p.card], dusk: [p.card], night: [p.card] },
  glow: "#000000", rim: p.card, contour: "rgba(0,0,0,0)", sheen: ["rgba(255,255,255,0)", "rgba(255,255,255,0)"],
  tintFill: { clay: solid(p.cardTint.clay), sage: solid(p.cardTint.sage), sand: solid(p.cardTint.sand), sky: solid(p.cardTint.sky) },
  well: "rgba(0,0,0,0)",
  controlFill: solid(p.raised), hudFill: solid(p.card),
}) as const;
function solid(color: string): InkFill { return { colors: [color], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } }; }

/** The light palette. */
export const light: Palette = {
  paper: "#f2ede8", card: "#fbf9f6", raised: "#f2f0ec", field: "#efe9e1", ink: "#1a1a1a", muted: "#6b6560", line: "rgba(0,0,0,0.10)",
  accent: "#1f4a6b", accentInk: "#ffffff", accentSubtle: "#e3ebf1",
  good: "#2d6a3e", caution: "#8a5a00", stop: "#a32d1c", unknown: "#6b6560",
  onInk: "#ffffff", tabLabel: "#58524d", edge: "#857e77", inkFill: inkFillBlack, record: "#b0442e", bar: "#ffffff", logo: "#1a1a1a",
  cardTint: { clay: "#efcfc2", sage: "#cfe0c8", sand: "#e8dccb", sky: "#cfdde8" },
  riders: ["#1e7380", "#a34393", "#5a6e1c", "#5241aa", "#89613e", "#b03b66", "#3d7157", "#8644a7"],
  gradient: ["#f8f4ef", "#f2ede8", "#efe6df"],
  tintMuted: "#58524d",
  ...plain({ accent: "#1f4a6b", record: "#b0442e", card: "#fbf9f6", raised: "#f2f0ec", cardTint: { clay: "#efcfc2", sage: "#cfe0c8", sand: "#e8dccb", sky: "#cfdde8" } }),
};

/** The dark palette, used at night and in ride mode. */
export const dark: Palette = {
  paper: "#121211", card: "#1c1c1a", raised: "#242422", field: "#2a2a27", ink: "#f2ede8", muted: "#a8a29b", line: "rgba(255,255,255,0.14)",
  accent: "#8fbbdc", accentInk: "#121211", accentSubtle: "#223644",
  good: "#6fbf83", caution: "#e0a43a", stop: "#ec8272", unknown: "#a8a29b",
  onInk: "#121211", tabLabel: "#bdb7b0", edge: "#7f7a73", inkFill: inkFillCream, record: "#b0442e", bar: "#1c1c1a", logo: "#ffffff",
  cardTint: { clay: "#4a2f27", sage: "#2f3d2f", sand: "#3d352a", sky: "#27363f" },
  riders: ["#45c0d3", "#ca7dbd", "#afd147", "#988cd4", "#bb8f68", "#d47d9d", "#6aaf8c", "#b484cd"],
  gradient: ["#1c1817", "#121211", "#100e0e"],
  tintMuted: "#bdb7b0",
  ...plain({ accent: "#8fbbdc", record: "#b0442e", card: "#1c1c1a", raised: "#242422", cardTint: { clay: "#4a2f27", sage: "#2f3d2f", sand: "#3d352a", sky: "#27363f" } }),
};

/** Four soft tints (sand, sage, clay, sky), kept outside the two palettes. */
export const tints = { sand: "#e8dccb", sage: "#cfe0c8", clay: "#efcfc2", sky: "#cfdde8" } as const;

/** Colours that do not change with the theme. */
export const fixed = {
  white: "#ffffff",
  ink: "#1a1a1a",
  /** The ink fill of surfaces that are dark in both themes (the ride bar, the action banner): text on them is the dark palette's. */
  inkFill: inkFillBlack,
  /** Shadows. */
  shadow: "#000000",
  /** Behind the app on a wide web window. */
  frame: "#d9d4ce",
  /** The Stop button while held (white text on it). */
  stopFill: "#a32d1c",
  /** Pressed state of a dark control. */
  darkPressed: "#2c2c2a",
  /** Map and route art. */
  mapDay: "#e6e1da",
  mapNight: "#232321",
  artNight: "#2b2a27",
  route: "#1f4a6b",
  track: "#d9480f",
  /** The heat map colours on the light map, from a road ridden once to the road ridden most: a soft red, a warm red, the brand red (#be3a23), and a deep red. */
  heat: ["#f2a28c", "#e0553a", "#be3a23", "#7e1f12"],
  /** The same, for the dark map (inverted colours), where deep reds would vanish: the brand red brightens to orange-red, light orange and a pale glow. */
  heatNight: ["#b0442e", "#e2553a", "#ff8a5c", "#ffd9c4"],
  /** The road to a place the rider is being guided to. */
  position: "#1f6feb",
  /** The rider's own pointer on a map: the Myto brand red. */
  puck: "#be3a23",
} as const;
