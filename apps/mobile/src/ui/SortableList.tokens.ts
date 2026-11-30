/** How a dragged row looks and moves (ui/SortableList). */
import { motion, size, space } from '@/theme/tokens';

export const sortable = {
  /** How long the handle is held before the row lifts. A finger that moves sooner is scrolling the page. */
  holdMs: 200,
  gap: space[2],
  /** The space the drag handle takes, big enough for a gloved thumb. */
  handle: size.target,
  liftScale: 1.02,
  /** How long the other rows take to step aside. */
  shiftMs: motion.duration.quick,
  /** The dropped row settling into its place. */
  spring: motion.settle,
} as const;
