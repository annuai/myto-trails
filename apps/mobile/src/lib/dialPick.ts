/**
 * Which option of a dial the finger points at: the one whose direction (degrees, 0 to the right, -90 straight up) is closest to the
 * drag's, once it has moved `dead` points from where it pressed; nothing before that, so a hold released in place cancels.
 */
export function pointedAt(dx: number, dy: number, angles: readonly number[], dead: number): number | undefined {
  if (Math.hypot(dx, dy) < dead || !angles.length) return undefined;
  const a = (Math.atan2(dy, dx) * 180) / Math.PI;
  const off = (b: number) => Math.abs(((a - b + 540) % 360) - 180);
  return angles.reduce((best, b, i) => (off(b) < off(angles[best]!) ? i : best), 0);
}
