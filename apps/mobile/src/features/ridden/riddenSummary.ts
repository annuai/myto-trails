// What the You page's distance card says, worked out from the rides (kept apart from the card so it can be tested).
import type { Ride } from '@/store/rides';

/** What the card reads from the rides: real ones only (samples and simulated rides do not count as riding). */
export function riddenSummary(rides: Ride[]) {
  const real = rides.filter((r) => !r.sample && !r.simulated).sort((a, b) => b.startedAt - a.startedAt);
  const km = real.reduce((n, r) => n + r.distanceKm, 0);
  const longest = real.reduce((n, r) => Math.max(n, r.distanceKm), 0);
  const first = real.at(-1);
  const since = first ? new Date(first.startedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : '';
  return { km, longest, since, count: real.length, rides: `${real.length} ride${real.length === 1 ? '' : 's'}` };
}
