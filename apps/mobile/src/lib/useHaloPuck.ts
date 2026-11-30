import { useState } from 'react';
import { haloShown, type Puck } from './puck';

/** The pointer with its accuracy only while the halo should show (see `haloShown`), which depends on whether it showed a moment ago. */
export function useHaloPuck(at: Puck | undefined): Puck | undefined {
  const [shown, setShown] = useState(false);
  const next = haloShown(shown, at?.accM);
  // Set while drawing, as React allows for state worked out from props: the same input gives the same answer, so it settles at once.
  if (next !== shown) setShown(next);
  return at && !next ? { ...at, accM: undefined } : at;
}
