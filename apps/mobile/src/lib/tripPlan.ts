import type { Status } from '@/ui/Chip';
import { clockLabel } from './community';
import { addDays, daysUntil, formatShort, todayISO } from './dates';
import type { TripStop } from './tripStops';

/** One day of a trip: a note and the places to go. Days stored before this had a `route` too: `lib/tripMigrate` converts it. */
export type TripDay = { id: string; note?: string; /** The places of the day, in the order they are ridden. */ stops?: TripStop[] };

/** The published trail of a day, as it was when chosen. */
export type DayTrail = { slug: string; name: string; status: Status; statusLabel: string };

/** The first trail among a day's places. */
export function dayTrail(day: TripDay | undefined): DayTrail | undefined {
  for (const s of day?.stops ?? []) if (s.line?.kind === 'trail') return { slug: s.line.slug, name: s.name, status: s.line.status, statusLabel: s.line.statusLabel };
  return undefined;
}

/** "Bengaluru → Madikeri": the first place to the last, or the only one. Pass-through places only steer the road, so they never name a day. */
export function dayTitle(day: TripDay | undefined): string | undefined {
  const names = (day?.stops ?? []).filter((s) => !s.via).map((s) => s.name);
  return names.length > 1 ? `${names[0]} → ${names[names.length - 1]}` : names[0];
}

/**
 * A trip with a start date is planned ahead; one without (made before dates existed) is only a record of rides. A trip that was
 * never started has nothing recorded: it ends as `missed`, with its plan still there to move to another day.
 */
export type TripStatus = 'logged' | 'upcoming' | 'ready' | 'active' | 'done' | 'missed';
export type Schedule = { startDate?: string; days?: unknown[]; startedAt?: number; endedAt?: number; /** Minutes after midnight that each day starts. */ startTime?: number };

/** The time a trip starts unless the rider chooses another: early, as most rides begin. */
export const DEFAULT_START_TIME = 7 * 60;
/** How long before the start time the rider is reminded to open the app and start recording. */
export const REMIND_BEFORE_MIN = 10;
export const startTimeText = (minutes: number) => clockLabel(minutes);
/** What the rider can choose in Notifications: how long before a trip starts to be reminded. 0 is off. */
export const LEAD_CHOICES = [0, 5, 10, 15, 30, 60] as const;
export const leadLabel = (min: number) => (min === 0 ? 'Off' : min === 60 ? '1 hour' : `${min} min`);

/** The most days in a trip. */
export const MAX_TRIP_DAYS = 30;
const count = (t: Schedule) => Math.max(1, t.days?.length ?? 1);

/** The date of a trip's day, counted from its start date. */
export const dayDate = (startDate: string, index: number) => addDays(startDate, index);
/** The date of a trip's last day. */
export const lastDate = (t: Schedule & { startDate: string }) => addDays(t.startDate, count(t) - 1);

/**
 * Where a trip stands. It starts only when the rider says so: from its first day on it is `ready` (the Start trip button
 * shows), not `active`. A trip the rider ended, or one that ran past its last day, is `done`; one that was never started and whose
 * last day has passed is `missed`.
 */
export function tripStatus(t: Schedule, today: string = todayISO()): TripStatus {
  if (!t.startDate) return 'logged';
  if (t.endedAt) return 'done';
  const end = lastDate({ ...t, startDate: t.startDate });
  if (today > end) return t.startedAt ? 'done' : 'missed';
  if (t.startedAt) return 'active';
  return today >= t.startDate ? 'ready' : 'upcoming';
}

/** Which day (0 is the first) a date falls on, clamped to the trip's days. Null for a trip with no start date. */
export function dayIndexOn(t: Schedule, date: string = todayISO()): number | null {
  if (!t.startDate) return null;
  return Math.max(0, Math.min(count(t) - 1, daysUntil(date, t.startDate)));
}

const RANK: Record<TripStatus, number> = { active: 0, ready: 1, upcoming: 2, done: 3, missed: 3, logged: 4 };

/** The trip to show first: one under way, then one ready to start, then the nearest coming up. Finished and undated trips never. */
export function soonestTrip<T extends Schedule>(trips: T[], today: string = todayISO()): T | undefined {
  return trips
    .filter((t) => RANK[tripStatus(t, today)] <= 2)
    .sort((a, b) => RANK[tripStatus(a, today)] - RANK[tripStatus(b, today)] || (a.startDate ?? '').localeCompare(b.startDate ?? ''))[0];
}

/** "Today", "Tomorrow", "In 5 days", "Day 2 of 4" for a trip under way, "Finished" or "Missed". */
export function whenText(t: Schedule, today: string = todayISO()): string {
  const s = tripStatus(t, today);
  if (!t.startDate || s === 'logged') return '';
  if (s === 'active') return `Day ${(dayIndexOn(t, today) ?? 0) + 1} of ${count(t)}`;
  if (s === 'done') return 'Finished';
  if (s === 'missed') return 'Missed';
  const d = daysUntil(t.startDate, today);
  return d <= 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`;
}

/** "3 Nov", or "3 to 6 Nov" for a trip of several days. */
export function rangeText(t: Schedule): string {
  if (!t.startDate) return '';
  const end = lastDate({ ...t, startDate: t.startDate });
  return end === t.startDate ? formatShort(t.startDate) : `${formatShort(t.startDate)} to ${formatShort(end)}`;
}

/** The days list resized to `n`, keeping what is on the days that stay. */
export function resizeDays(days: TripDay[] | undefined, n: number, newId: () => string): TripDay[] {
  const keep = (days ?? []).slice(0, Math.max(1, Math.min(MAX_TRIP_DAYS, n)));
  while (keep.length < Math.max(1, Math.min(MAX_TRIP_DAYS, n))) keep.push({ id: newId() });
  return keep;
}

/** Documents whose date runs out before the trip's last day, so the rider can renew them first. */
export function expiringBefore(docs: { label: string; validTill?: string }[], endDate: string): { label: string; validTill: string }[] {
  return docs.flatMap((d) => (d.validTill && d.validTill <= endDate ? [{ label: d.label, validTill: d.validTill }] : []));
}
