/**
 * Decides which way up the live ride screen should be, from the accelerometer. Android turns the screen on any sharp enough tilt, so a
 * bump or a pothole flips it mid-ride; here a new side must be held, quietly, for a while before it counts, and for longer when moving.
 */

/** The screen ways up the ride can be drawn in, named as `expo-screen-orientation` names its locks. */
export type Side = 'PORTRAIT_UP' | 'LANDSCAPE_LEFT' | 'LANDSCAPE_RIGHT';

/** How near a side's exact angle the phone must be. The 30 degree bands left between sides keep a phone near the diagonal from flapping. */
export const SIDE_WITHIN_DEG = 30;
/** Within this of lying flat, which side is down is decided by noise and braking, so nothing changes. */
export const FLAT_DEG = 35;
/** Time constant of the filter that takes gravity out of the shaking. */
export const GRAVITY_TAU_MS = 400;
/** The most the filtered pull may exceed 1 g while a turn is counted: more means the bike is adding acceleration of its own. */
export const STEADY_G = 0.15;
/** One raw sample this far from 1 g is a jolt and starts the wait again. Lower values were tripped by engine vibration so often that no turn went through. */
export const JOLT_G = 0.6;
export const HOLD_STOPPED_MS = 700;
export const HOLD_MOVING_MS = 2000;
/** Samples further apart than this say nothing about what happened between them. */
export const GAP_MS = 500;

/** One accelerometer reading as Android gives it: in g, pointing up. Upright is y = +1; the top of the phone to the left is x = +1. */
export type Vector = { x: number; y: number; z: number };
export type RotationSample = Vector & { /** ms, from any clock that only runs forward */ t: number; moving: boolean; autoRotate: boolean };
export type RotationState = {
  side: Side;
  /** the filtered gravity and when its last sample was */
  gravity?: Vector & { t: number };
  /** the other side now being waited on */
  candidate?: { side: Side; since: number };
};

const DEG = 180 / Math.PI;

/** The side of the phone that is down, or undefined when it is flat, upside down or between two sides. */
export function sideDown({ x, y, z }: Vector): Side | undefined {
  const inPlane = Math.hypot(x, y);
  if (inPlane === 0 || Math.atan2(inPlane, Math.abs(z)) * DEG < FLAT_DEG) return undefined;
  const phi = Math.atan2(x, y) * DEG;
  if (Math.abs(phi) <= SIDE_WITHIN_DEG) return 'PORTRAIT_UP';
  if (Math.abs(phi - 90) <= SIDE_WITHIN_DEG) return 'LANDSCAPE_RIGHT';
  if (Math.abs(phi + 90) <= SIDE_WITHIN_DEG) return 'LANDSCAPE_LEFT';
  return undefined;
}

export const initialRotation = (side: Side): RotationState => ({ side });

/** Takes one sample and says which side the screen should now show. */
export function stepRotation(state: RotationState, { t, x, y, z, moving, autoRotate }: RotationSample): { state: RotationState; side: Side } {
  const last = state.gravity;
  const fresh = !last || t < last.t || t - last.t > GAP_MS;
  const a = fresh ? 1 : 1 - Math.exp(-(t - last.t) / GRAVITY_TAU_MS);
  const gravity = fresh ? { t, x, y, z } : { t, x: last.x + a * (x - last.x), y: last.y + a * (y - last.y), z: last.z + a * (z - last.z) };
  const down = sideDown(gravity);
  // Only too much pull is refused: part way through a turn the filtered pull is shorter than 1 g, and refusing that delayed every turn.
  const quiet = Math.abs(Math.hypot(x, y, z) - 1) <= JOLT_G && Math.hypot(gravity.x, gravity.y, gravity.z) <= 1 + STEADY_G;
  if (!autoRotate || !quiet || !down || down === state.side) return { state: { side: state.side, gravity }, side: state.side };
  const candidate = !fresh && state.candidate?.side === down ? state.candidate : { side: down, since: t };
  if (t - candidate.since < (moving ? HOLD_MOVING_MS : HOLD_STOPPED_MS)) return { state: { side: state.side, gravity, candidate }, side: state.side };
  return { state: { side: down, gravity }, side: down };
}
