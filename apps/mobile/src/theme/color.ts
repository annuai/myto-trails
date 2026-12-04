/** A `#rrggbb` (or `#rgb`) colour with the given opacity (0 to 1), as an `rgba()` string. */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((ch) => ch + ch).join('') : h.slice(0, 6);
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * A colour split into its opaque part and its alpha, for SVG gradient stops. On the phones react-native-svg ignores the alpha inside a
 * stop's colour and applies only `stopOpacity`, so `rgba(110,58,48,0.10)` drew the page's contour lines at full strength (2026-12-03);
 * the web kept the alpha, which hid it there. Colours without an alpha come back with 1.
 */
export function splitAlpha(color: string): { color: string; alpha: number } {
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(color.trim());
  return m ? { color: `rgb(${m[1]},${m[2]},${m[3]})`, alpha: Number(m[4]) } : { color, alpha: 1 };
}
