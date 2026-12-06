import { fixed } from '@/theme/tokens';
import { MAP_SCALE } from './style';

/** The accuracy halo: its smallest radius in pixels (it must show round the pointer's white disc), and the closest zoom it is sized for. */
export const puck = { haloMinR: 24 * MAP_SCALE, haloMaxZoom: 22 } as const;
/** The halo's radius at every zoom: the accuracy on the ground, doubling with each level. Zoom may only feed the outer expression, so the smallest size is applied at each stop. */
const haloRadius = ['interpolate', ['exponential', 2], ['zoom'], ...Array.from({ length: puck.haloMaxZoom + 1 }, (_, z) => [z, ['max', puck.haloMinR, ['*', ['get', 'r0'], 2 ** z]]]).flat()];

/**
 * How the rider's pointer is drawn (the same on the phone's map and the web one): while the fix is poor, a soft ring in the brand red as wide as it may be off; then either a red arrow on a
 * white disc when the way they face is known, or a red dot ringed in white when it is not. Everything lies flat on the ground, so it tilts
 * with the map. Bottom to top.
 */
export const PUCK_ARROW = 'rider-arrow';
/** The arrow's outline on a 24 by 24 field, centred, pointing north. */
export const PUCK_ARROW_PATH = 'M12 2.5 19 21.5 12 17.5 5 21.5Z';
export const PUCK_ARROW_SIZE = 24;
const flat = { 'circle-pitch-alignment': 'map' } as const;
const facing = ['has', 'heading'], still = ['!', ['has', 'heading']];

export const puckLayers = [
  { id: 'puck-halo', type: 'circle', filter: ['has', 'r0'], paint: { ...flat, 'circle-radius': haloRadius, 'circle-color': fixed.puck, 'circle-opacity': 0.16, 'circle-stroke-color': fixed.puck, 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.45 } },
  { id: 'puck-disc', type: 'circle', filter: facing, paint: { ...flat, 'circle-radius': 17 * MAP_SCALE, 'circle-color': fixed.white, 'circle-stroke-color': fixed.ink, 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.2 } },
  { id: 'puck-dot', type: 'circle', filter: still, paint: { ...flat, 'circle-radius': 10 * MAP_SCALE, 'circle-color': fixed.puck, 'circle-stroke-color': fixed.white, 'circle-stroke-width': 3 * MAP_SCALE } },
  // Turned against the map, not the screen, so it faces the right way however the map is turned, with nothing to read back from the map.
  { id: 'puck-arrow', type: 'symbol', filter: facing, layout: { 'icon-image': PUCK_ARROW, 'icon-size': MAP_SCALE, 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } },
] as const;
