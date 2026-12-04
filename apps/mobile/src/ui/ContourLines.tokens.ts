/**
 * Line widths of the contour lines (every fourth height is an index contour, drawn heavier, as on a survey map), how far they drift
 * against the scroll, and where down the drawing they start to fade out (0 top, 1 bottom).
 */
export const contourLines = { line: 1, index: 1.75, parallax: 0.25, fadeFrom: 0.35 } as const;
