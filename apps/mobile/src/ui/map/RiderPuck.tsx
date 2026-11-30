import { useState } from 'react';
import { GeoJSONSource, Images, Layer } from '@maplibre/maplibre-react-native';
import { puckData, type Puck } from '@/lib/puck';
import { useGlidingPuck } from '@/lib/useGlidingPuck';
import { useHaloPuck } from '@/lib/useHaloPuck';
import { PUCK_ARROW, puckLayers } from './puck.tokens';

const images = { [PUCK_ARROW]: require('../../../assets/map/rider-arrow.png') as number };

/**
 * The rider's pointer, drawn by the map itself at their coordinates, so no camera move, tilt or turn of the phone can pull it away from them.
 * It holds its own state: its steps redraw only this, not the map around it. Draw it after the map's lines, so it lies over them.
 */
export function RiderPuck({ at, glideMs }: { at?: Puck; glideMs: number }) {
  const target = useHaloPuck(at);
  const [shown, setShown] = useState<Puck | undefined>(target);
  useGlidingPuck(target, glideMs, setShown);
  return (
    <>
      <Images images={images} />
      <GeoJSONSource id="puck" data={puckData(shown)}>
        {puckLayers.map((l) => <Layer key={l.id} {...(l as unknown as React.ComponentProps<typeof Layer>)} />)}
      </GeoJSONSource>
    </>
  );
}
