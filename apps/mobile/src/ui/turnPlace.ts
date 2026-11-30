// Where the cover shown while the phone turns sits: worked out for the screen as drawn, so that it only has a size once the screen has turned.

type Edges = { left?: number; right?: number; top?: number; bottom?: number };

/** Many times the strip, so the cover fills the turned screen from the corner the strip touches. Of a strip of nothing it is still nothing. */
const FILL = '2000%';

/**
 * For a screen drawn at `width` by `height`. `strip` is pinned past the middle of the longer side's growth: upright it starts to the right of
 * the screen, sideways below it, and so has no size until the screen becomes that wide or that tall. `fill` grows out of the strip over the
 * whole screen. `spinner` is placed from the same corner, at the middle of the turned screen (its sides swapped).
 */
export function turnCover(width: number, height: number) {
  const past = (width + height) / 2;
  return height >= width
    ? { strip: { left: past, right: 0, top: 0, bottom: 0 } as Edges, fill: { right: 0, bottom: 0, width: FILL, height: FILL } as const, spinner: { right: height / 2, bottom: width / 2 } }
    : { strip: { left: 0, right: 0, top: past, bottom: 0 } as Edges, fill: { left: 0, bottom: 0, width: FILL, height: FILL } as const, spinner: { left: height / 2, bottom: width / 2 } };
}
