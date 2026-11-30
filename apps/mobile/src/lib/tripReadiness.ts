// Whether a trip is ready to ride: a list of checks.

import type { Status } from '@/ui/Chip';

/** One check: its label, status, the word shown and where to go to fix it. */
export type TripCheck = { label: string; status: Status; word: string; go?: string };

/**
 * What the pre-ride list says about the trip that is under way: whether today has places to go and how much of the pack list is done.
 * These are reminders. Nothing here says a ride is safe, and none of it stops a ride from starting.
 */
export function tripChecks(t: { /** How many places today goes to (pass through not counted). */ places?: number; pack: { total: number; done: number } }): TripCheck[] {
  const { total, done } = t.pack;
  return [
    t.places ? { label: 'Places today', status: 'good', word: String(t.places) } : { label: 'Places today', status: 'caution', word: 'None chosen' },
    total === 0 ? { label: 'Pack list', status: 'caution', word: 'No list' }
      : done >= total ? { label: 'Pack list', status: 'good', word: 'All packed' }
      : { label: 'Pack list', status: 'caution', word: `${done} of ${total} packed` },
  ];
}
