// The moving line (ui/Marquee): how fast it goes, how long it rests, and the room between one round and the next.

import { space } from '@/theme/tokens';

export const marquee = {
  /** Points a second: slow enough to read at a glance on a handlebar. */
  speed: 30,
  /** The rest before each round, so the start of the line can be read still. */
  pauseMs: 2500,
  /** Between the end of the line and the start of its next copy. */
  gap: space[8],
  /** Each copy's width is rounded up to this step: a changing number then leaves the movement alone instead of restarting it. */
  step: space[8],
} as const;
