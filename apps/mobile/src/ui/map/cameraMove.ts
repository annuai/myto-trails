import { size, space } from '@/theme/tokens';

/**
 * Sends a map camera move and never lets it fail loudly. The camera's commands (flyTo, easeTo, fitBounds, jumpTo) are async native calls:
 * one sent just as the map is torn down (a screen left mid-move, a ride ended) rejects with "Invalid `reactTag` ... could not find MLRNCamera",
 * and a plain try/catch only sees the immediate throw, so that rejection surfaced as an unhandled one (Sentry MYTO-MOBILE-3 and -5).
 * A move that does not land is harmless: the next position or fit moves the camera again.
 */
export function safeMove(move: () => Promise<unknown> | void): void {
  try { Promise.resolve(move()).catch(() => {}); } catch { /* the map is not drawn yet */ }
}

/** How far the map leans back while navigating, in degrees from straight down. */
export const TILT_DEG = 50;
/** While tilted, this share of the clear part is added above, so the rider sits low in it and sees the road ahead. */
export const TILT_LEAD = 0.35;
/** How much closer the tilted map comes than the zoom the rider chose. */
const TILT_ZOOM = 1;
export const MIN_FOLLOW_ZOOM = 11, MAX_FOLLOW_ZOOM = 19;

/**
 * Whether this map may lean back: it follows the rider and draws their pointer, which is the live ride, with or without a destination (riding
 * free had no 3D view). A small map that only keeps the rider centred (the Record page) draws no pointer and stays flat.
 */
export const canTilt = ({ follow, pointer }: { follow?: boolean; pointer?: boolean }): boolean => !!follow && !!pointer;

/**
 * How far from the top the map's own compass goes, on the right: under the enlarge button, or under what the screen floats over that corner
 * (`coveredTopRight`, its height from the top of the map), which would otherwise lie on top of it.
 */
export const compassTop = (coveredTopRight?: number): number => (coveredTopRight ? coveredTopRight + space[2] : size.compact + space[4]);

type Covered = { top: number; bottom: number; left?: number };

/**
 * How the following camera looks at the rider: flat or tilted, and what is kept clear around them. The padding is always stated, zeros
 * included: a move without one leaves Android on the last padding it was given, which after the phone turns belongs to the other way up.
 */
export function followView({ tilted, zoom, covered, height }: { tilted: boolean; zoom: number; covered?: Covered; height: number }) {
  const top = covered?.top ?? 0, bottom = covered?.bottom ?? 0, left = covered?.left ?? 0;
  const lead = tilted ? Math.max(0, height - top - bottom) * TILT_LEAD : 0;
  return { pitch: tilted ? TILT_DEG : 0, zoom: Math.min(MAX_FOLLOW_ZOOM, zoom + (tilted ? TILT_ZOOM : 0)), padding: { top: top + lead, right: 0, bottom, left } };
}

const ZOOM_EASE_MS = 120, FOLLOW_EASE_MS = 900;
/**
 * How long the following camera takes to its next stop. A switch between 2D and 3D is instant: as a 500 ms glide it was cut short by the
 * map's new inset on iPhone and, standing still, nothing moved it again. A new map size (the phone turned) also lands at once; a pinch eases
 * briefly; otherwise the camera glides over the time between fixes.
 */
export function followMoveMs(c: { sizeChanged: boolean; pitchChanged: boolean; zoomChanged: boolean; glideMs?: number }): number {
  if (c.sizeChanged || c.pitchChanged) return 0;
  return c.zoomChanged ? ZOOM_EASE_MS : c.glideMs ?? FOLLOW_EASE_MS;
}
