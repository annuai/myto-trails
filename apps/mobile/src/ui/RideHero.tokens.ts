/**
 * The ride story's hero card: its height; how strongly the streets are veiled in the card's colour (`veil`, 0 to 1); and the fade from
 * the left edge that keeps the figures readable over the map, solid at `fade.from` and clear by `fade.to` (fractions of the width).
 */
export const rideHero = { height: 300, veil: 0.3, fade: { alpha: 0.92, to: 0.72 } } as const;
