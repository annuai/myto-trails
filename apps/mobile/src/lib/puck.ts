import { norm, turnBetween } from './rideCamera';

/** Where the rider's pointer is drawn: a spot on the map, the way it faces when that is known, and how far off it may be (`accM`, in metres) when the map should show that. */
export type Puck = { lat: number; lng: number; heading?: number; accM?: number };

/** The halo appears when the fix is worse than the first and goes when it is better than the second: apart, so it does not blink at the edge. */
const HALO_ON_M = 25, HALO_OFF_M = 15;
export const haloShown = (prev: boolean, accM: number | undefined): boolean => accM !== undefined && (accM > HALO_ON_M || (prev && accM >= HALO_OFF_M));

/** Metres in one pixel at zoom 0 on the equator. MapLibre's world is 512 pixels round there, not the 256 of older web maps (which would draw the halo half size). */
const M_PER_PX_Z0 = 40_075_016.686 / 512;
/** The radius in pixels at zoom 0 of `accM` metres on the ground at this latitude; each zoom level doubles it. */
export const haloR0 = (accM: number, lat: number): number => accM / (M_PER_PX_Z0 * Math.cos((lat * Math.PI) / 180));

/** The pointer `t` of the way (0 to 1) from one fix to the next, turning the short way round. */
export function blendPuck(from: Puck, to: Puck, t: number): Puck {
  if (t >= 1) return to;
  const mix = (a: number, b: number) => a + (b - a) * Math.max(0, t);
  const heading = from.heading === undefined || to.heading === undefined ? to.heading : norm(from.heading + turnBetween(from.heading, to.heading) * Math.max(0, t));
  const accM = from.accM === undefined || to.accM === undefined ? to.accM : mix(from.accM, to.accM);
  return { lat: mix(from.lat, to.lat), lng: mix(from.lng, to.lng), ...(heading === undefined ? {} : { heading }), ...(accM === undefined ? {} : { accM }) };
}

/** The pointer as map data: one point, carrying `heading` only when it is known (the map picks the arrow or the dot by that) and the halo's `r0` only when it has an accuracy to show. */
export const puckData = (p: Puck | undefined) => ({
  type: 'FeatureCollection' as const,
  features: p ? [{ type: 'Feature' as const, properties: { ...(p.heading === undefined ? {} : { heading: p.heading }), ...(p.accM === undefined ? {} : { r0: haloR0(p.accM, p.lat) }) }, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] } }] : [],
});
