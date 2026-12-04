import { haversine, type LatLng } from '../geo';
import { reachById, type Reach } from './terrains';

/** A place that could be the destination. `id` is OpenStreetMap's (type/number), so a place seen once is never offered again this session. */
export type Candidate = { id: string; name: string; point: LatLng };

/** Fisher-Yates, with the random source passed in so a test can fix it. */
export function shuffled<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The candidates worth trying, in random order: inside the reach's distance band from `here`, and not one already `seen` (offered and
 * refused, or taken). Deliberately uniform, with no taste applied: random is what was asked for.
 */
export function pickOrder(candidates: readonly Candidate[], here: LatLng, reach: Reach, seen: readonly string[] = [], rng: () => number = Math.random): Candidate[] {
  const { minKm, maxKm } = reachById(reach);
  const skip = new Set(seen);
  return shuffled(candidates.filter((c) => {
    if (skip.has(c.id)) return false;
    const km = haversine(here, c.point) / 1000;
    return km >= minKm && km <= maxKm;
  }), rng);
}
