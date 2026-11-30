import type { Map as MlMap } from 'maplibre-gl';
import { fixed } from '@/theme/tokens';
import { PUCK_ARROW, PUCK_ARROW_PATH, PUCK_ARROW_SIZE } from './puck.tokens';

/** Drawn at three times its size, so it stays sharp on a dense screen. */
const SCALE = 3;

/** Adds the pointer's arrow to the browser map, drawn here from the same outline as the phone's picture of it (assets/map/rider-arrow.png). */
export function addPuckArrow(m: MlMap): void {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PUCK_ARROW_SIZE * SCALE;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.scale(SCALE, SCALE);
  g.fillStyle = g.strokeStyle = fixed.puck;
  g.lineWidth = 2;
  g.lineJoin = 'round';
  const path = new Path2D(PUCK_ARROW_PATH);
  g.fill(path);
  g.stroke(path);
  if (!m.hasImage(PUCK_ARROW)) m.addImage(PUCK_ARROW, g.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: SCALE });
}
