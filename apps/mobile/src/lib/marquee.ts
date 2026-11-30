// When a one-line text moves, and how far and how long each round is. The drawing is in ui/Marquee.

import { marquee } from '@/ui/Marquee.tokens';

export type MarqueePlan = { scroll: boolean; /** The room each copy of the text takes. */ slotW: number; /** How far one round travels. */ distance: number; durationMs: number };
const STILL: MarqueePlan = { scroll: false, slotW: 0, distance: 0, durationMs: 0 };
/** Layout widths are fractions: a text within this of its box fits it. */
const FITS_WITHIN = 0.5;

/** The text moves only when it is wider than its box and the phone does not ask for less motion. */
export function marqueePlan({ textW, boxW, reduced }: { textW: number; boxW: number; reduced: boolean }): MarqueePlan {
  if (reduced || boxW <= 0 || textW <= boxW + FITS_WITHIN) return STILL;
  const slotW = Math.ceil(textW / marquee.step) * marquee.step;
  const distance = slotW + marquee.gap;
  return { scroll: true, slotW, distance, durationMs: (distance / marquee.speed) * 1000 };
}
