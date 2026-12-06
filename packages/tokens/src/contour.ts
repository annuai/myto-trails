// The Contour look's colours (an opt-in style, docs/design-tokens.md "Themes"). Same paper, ink, survey blue and status colours as
// Survey, so it still reads as Myto; what changes is light: gradient fills, a time-of-day sky on hero cards, coloured glows instead of
// grey shadows, a lit top edge on cards and faint topographic contour lines. Its gradients are warmed with a slight hint of the brand red
// (#be3a23), never blue: survey blue stays for text and links (`accent`), where it is a colour, not a fill. Every value is held to the same contrast tests as Survey.
import { light, dark, type InkFill, type Palette } from "./mobile";

const diagonal = { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } } as const;
const fill = (colors: readonly string[]): InkFill => ({ colors, ...diagonal });

/**
 * The ink as a surface in Contour: near-black with a slight warmth of the Myto brand red (#be3a23) and back, a hint rather than a colour, so a button carries the brand
 * instead of the survey blue (blue stays the accent: links, the accent button). White text is 7:1 or more on every stop.
 */
export const inkFillEmber: InkFill = fill(["#13161c", "#1a1618", "#2b1c1b", "#13161c"]);
/** The dark mode's ink fill: cream with a faint blush of the same red, with near-black text. */
export const inkFillBlush: InkFill = fill(["#f2ede8", "#f3eae5", "#f1e2da", "#f2ede8"]);

/** Contour by day: warmer paper, whiter cards, ink fills warmed with the brand red, an ember Record button and ember glows. */
export const contourLight: Palette = {
  ...light,
  paper: "#f1ebe3", card: "#fffdf9", raised: "#f3ede6", field: "#efe7dd",
  accentSubtle: "#e1ebf3",
  bar: "#fffdf9",
  inkFill: inkFillEmber,
  gradient: ["#fbf5ec", "#f1ebe3", "#efe7e0"],
  accentFill: fill(["#8f4a3c", "#7a3a2f"]),
  recordFill: fill(["#cf4a2c", "#a8321e"]),
  nightFill: inkFillEmber,
  sky: {
    dawn: ["#fcebdf", "#fdf4ea", "#fffdf9"],
    day: ["#f5ede4", "#f8f4ef", "#fffdf9"],
    dusk: ["#f9e6dc", "#f4e9e6", "#fffdf9"],
    night: ["#ece6e4", "#f3efed", "#fffdf9"],
  },
  glow: "#6e3a30",
  rim: "#ffffff",
  contour: "rgba(110,58,48,0.10)",
  sheen: ["rgba(255,255,255,0.16)", "rgba(255,255,255,0)"],
  // The action cards: each tint lit from the top left and deepening to the bottom right. The fourth (Survey's sky blue) is lavender
  // here, as Contour keeps blue off every fill (a dusty rose was tried and dropped on 2026-12-03: it read as a second clay).
  cardTint: { clay: "#f3d6c9", sage: "#d2e2c8", sand: "#e9dbc6", sky: "#e6d9ec" },
  // Three stops from a light top left to a saturated bottom right, the hue turning as it goes (apricot to coral, lime to leaf, gold to
  // amber, lilac to lavender) so a tile reads as lit, not flat; the same lightness steps, so no tile outshouts another. Deep enough to read as colour, not as a tinted card; the detail line is `tintMuted`, darker than
  // `tabLabel`, because the lower stops are past what that grey can read on (stops picked for 4.8:1 or more).
  tintFill: {
    clay: fill(["#f9d4b3", "#efb19d", "#e5958f"]),
    sage: fill(["#d1e1a4", "#a0cb8a", "#7bb880"]),
    sand: fill(["#f8d877", "#eeb569", "#e09a6b"]),
    sky: fill(["#e9d3f0", "#d0b6de", "#b6a2cd"]),
  },
  tintMuted: "#3d3431",
  well: "rgba(255,255,255,0.62)",
  controlFill: fill(["#f3ede6"]), hudFill: fill(["#fffdf9"]),
};

/** Contour by night: a cool blue-black, cards lit at the edge, cream ink fills blushing red and a deep sky on hero cards. */
export const contourDark: Palette = {
  ...dark,
  paper: "#0e1014", card: "#171a20", raised: "#1f232a", field: "#252a32",
  accentSubtle: "#1d3242",
  bar: "#171a20",
  inkFill: inkFillBlush,
  gradient: ["#1b1716", "#0e1014", "#0b0c0e"],
  accentFill: fill(["#e3ad9c", "#d4927f"]),
  recordFill: fill(["#cf4a2c", "#a8321e"]),
  nightFill: inkFillEmber,
  sky: {
    dawn: ["#2a2222", "#1e1c1f", "#171a20"],
    day: ["#2a2321", "#1f1c1e", "#171a20"],
    dusk: ["#2e2222", "#201c1f", "#171a20"],
    night: ["#201c1f", "#1b1a1d", "#171a20"],
  },
  glow: "#b88a7c",
  rim: "#2c313a",
  contour: "rgba(226,170,150,0.08)",
  sheen: ["rgba(255,255,255,0.35)", "rgba(255,255,255,0)"],
  cardTint: { clay: "#4d3129", sage: "#313f2e", sand: "#40372b", sky: "#3c3041" },
  // The same four, deep and saturated, lightest at the top left where the icon sits; the light text reads 4.6:1 or more on every stop.
  tintFill: {
    clay: fill(["#644021", "#572e21", "#3f1d1b"]),
    sage: fill(["#424c27", "#2c3e23", "#1a2b1b"]),
    sand: fill(["#534720", "#48361f", "#342419"]),
    sky: fill(["#5d3b68", "#443251", "#2b2435"]),
  },
  well: "rgba(255,255,255,0.08)",
  // The live ride screen (always dark): the controls and the cards over the map lit warm from the top left like the action cards,
  // so the screen is not a set of flat grey slabs; Stop takes `recordFill`. Kept dark and low in colour, as it is read at speed.
  controlFill: fill(["#3a2d27", "#2a2321", "#1f1c1e"]),
  hudFill: fill(["#2e2422", "#1f1c1e", "#171a20"]),
};
