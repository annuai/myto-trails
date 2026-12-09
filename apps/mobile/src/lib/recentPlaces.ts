import { haversine, type LatLng } from '@/lib/geo';

/** Where a recent place came from: the rider's own search, a Google Maps share, another phone, or Get lost. */
export type RecentSource = 'search' | 'maps' | 'handoff' | 'lost';
/** A place the rider searched for or was sent towards, newest first. */
export type RecentPlace = { name: string; detail?: string; lat: number; lng: number; at: number; from: RecentSource };

/** How many are kept; the oldest goes first. */
export const MAX_RECENTS = 50;
/** Two entries this close are the same spot, whatever they are called (a search and a share of one café). */
const SAME_SPOT_M = 75;
/** A same-named entry this close is the same place found again (a village's centre moves between searches). */
const SAME_NAME_M = 1000;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Is `r` the same place as `p`? Close by, or the same name not far off. */
export function samePlace(r: { name: string } & LatLng, p: { name: string } & LatLng): boolean {
  const m = haversine(r, p);
  return m <= SAME_SPOT_M || (m <= SAME_NAME_M && sameName(r.name, p.name));
}

/**
 * The list with `p` on top. An earlier entry for the same place is dropped, so a place visited again moves up instead of repeating; the list
 * never grows past MAX_RECENTS. A coordinate that is not a real one is ignored (a bad share must not put "0, 0" in the list).
 */
export function addRecent(list: RecentPlace[], p: Omit<RecentPlace, 'at'>, now: number): RecentPlace[] {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180 || !p.name.trim()) return list;
  const entry: RecentPlace = { ...p, name: p.name.trim(), at: now };
  return [entry, ...list.filter((r) => !samePlace(r, entry))].slice(0, MAX_RECENTS);
}

/** Places (recent or saved) whose name or detail holds every word typed, newest first: "mys pal" finds "Mysore Palace". */
export function matchRecents<T extends { name: string; detail?: string }>(list: T[], query: string, max: number): T[] {
  const words = query.toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!words.length) return [];
  return list.filter((r) => { const text = `${r.name} ${r.detail ?? ''}`.toLowerCase(); return words.every((w) => text.includes(w)); }).slice(0, max);
}

/** The second line of a recent row: where it is, else where it came from. */
export const recentSub = (r: RecentPlace): string => r.detail || { search: 'Searched', maps: 'From Google Maps', handoff: 'From your other phone', lost: 'Get lost' }[r.from];
