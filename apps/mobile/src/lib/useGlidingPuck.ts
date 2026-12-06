import { useEffect, useRef } from 'react';
import { blendPuck, type Puck } from './puck';

/** About 30 pictures a second: smooth to the eye, and half the work of every screen frame on a long ride. */
const FRAME_MS = 33;

/**
 * Glides the pointer from where it is drawn to each new fix, at a steady speed over `ms`: the same move the following camera makes, so the
 * two stay together and the pointer never jumps ahead of the map. `draw` is called with each step; nothing runs while the rider stands still.
 */
export function useGlidingPuck(target: Puck | undefined, ms: number, draw: (p: Puck | undefined) => void): void {
  const shown = useRef<Puck | undefined>(undefined);
  const paint = useRef(draw);
  useEffect(() => { paint.current = draw; });
  const lat = target?.lat, lng = target?.lng, heading = target?.heading, accM = target?.accM;
  useEffect(() => {
    const to = lat === undefined || lng === undefined ? undefined : { lat, lng, ...(heading === undefined ? {} : { heading }), ...(accM === undefined ? {} : { accM }) };
    const from = shown.current;
    const show = (p: Puck | undefined) => { shown.current = p; paint.current(p); };
    // No glide asked for (a replay that moves every frame): put it there at once.
    if (!to || !from || ms <= 0) { show(to); return; }
    const began = Date.now();
    let drawn = 0, frame = 0;
    const step = () => {
      const now = Date.now(), t = (now - began) / ms;
      if (t >= 1 || now - drawn >= FRAME_MS) { drawn = now; show(blendPuck(from, to, t)); }
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [lat, lng, heading, accM]); // eslint-disable-line react-hooks/exhaustive-deps -- one glide per new fix; `ms` is read at that moment
}
