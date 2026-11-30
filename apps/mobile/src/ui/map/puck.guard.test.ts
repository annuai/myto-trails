import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { puck, puckLayers } from './puck.tokens';

// Bug: the pointer was drawn two ways, a pin on the map and a picture held at the middle of the screen. The two disagreed whenever the camera
// was not exactly on the rider (flying back after "Centre the map on me", gliding between fixes, the phone turning), and each swap showed as a jump.
describe.each(['OsmMap.tsx', 'OsmMap.web.tsx'])('%s', (file) => {
  const source = readFileSync(join(__dirname, file), 'utf8');
  it('draws the rider only as part of the map, never as a view placed over the screen', () => {
    expect(source).not.toMatch(/HeadingPointer|arrowFixed/);
    expect(source).toMatch(/RiderPuck|puckLayers/);
  });
});

describe('the accuracy halo layer', () => {
  const halo = puckLayers.find((l) => l.id === 'puck-halo') as { filter?: unknown; paint: Record<string, unknown> };
  // Without the filter the ring is drawn round every fix, good or bad.
  it('is drawn only for a pointer that carries a radius', () => expect(halo.filter).toEqual(['has', 'r0']));
  it('is sized from that radius by zoom, and never smaller than the smallest ring', () => {
    const [op, curve, input, ...stops] = halo.paint['circle-radius'] as unknown[];
    expect([op, curve, input]).toEqual(['interpolate', ['exponential', 2], ['zoom']]);
    expect(stops.slice(0, 2)).toEqual([0, ['max', puck.haloMinR, ['*', ['get', 'r0'], 1]]]);
    expect(stops.slice(-2)).toEqual([puck.haloMaxZoom, ['max', puck.haloMinR, ['*', ['get', 'r0'], 2 ** puck.haloMaxZoom]]]);
  });
});
