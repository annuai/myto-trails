// Trips saved before days held places (docs/superpowers/specs/2026-11-28-trip-day-legs-design.md): a day's `route` becomes places.
// Pure, and safe to run again and again: the phone's own store, other phones' trips and old backups all pass through here.

import type { Trip } from '@/store/trips';
import type { TripDay } from './tripPlan';
import { trailStop, type TripStop } from './tripStops';

/** A route the rider made, as the old `myto-routes` store and older backups hold it. */
export type LegacyRoute = { id: string; name: string; points: { lat: number; lng: number }[]; distanceKm: number; createdAt: number; /** Set once it was shared as a link. */ sharedUrl?: string };
/** A route link the rider shared. It still works until they delete it on the server, by `id`. */
export type LegacyLink = { id: string; url: string; name: string };
/** Where a trail starts, when this phone knows. */
export type TrailPoint = (slug: string) => { lat: number; lng: number } | undefined;

/** The longest name a stop's field accepts. */
const NAME_MAX = 60;
type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPoint = (p: unknown): p is { lat: number; lng: number } => isObject(p) && Number.isFinite(p.lat) && Number.isFinite(p.lng);
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** The route's first and last point as places, or nothing when it has no usable line. */
function routeEnds(dayId: string, r: LegacyRoute): [TripStop, TripStop] | undefined {
  const a: unknown = r.points?.[0], b: unknown = r.points?.[r.points.length - 1];
  if (!Array.isArray(r.points) || r.points.length < 2 || !isPoint(a) || !isPoint(b)) return undefined;
  const name = text(r.name) ? r.name.trim() : 'Route';
  const named = /^(.+?)\s+to\s+(.+)$/i.exec(name);
  const [from, to] = named ? [named[1]!, named[2]!] : [`${name.slice(0, NAME_MAX - ' start'.length)} start`, name];
  // Ids come from the day and the route, so two phones converting the same trip agree.
  const stop = (end: string, label: string, p: { lat: number; lng: number }): TripStop => ({ id: `${dayId}:${end}:${r.id}`, name: label.slice(0, NAME_MAX), kind: 'other', point: { lat: p.lat, lng: p.lng } });
  return [stop('start', from, a), stop('end', to, b)];
}

/** One day with its old route turned into places. Whatever cannot be converted is returned as it was, the same object. */
function normalizeDay(day: TripDay, routes: LegacyRoute[] | undefined, trailPoint: TrailPoint | undefined): TripDay {
  if (!isObject(day) || (day.stops !== undefined && !Array.isArray(day.stops))) return day;
  const { route, ...rest } = day as TripDay & { route?: unknown };
  let out: TripDay = day;
  if (isObject(route) && route.kind === 'trail' && text(route.slug)) {
    const stops = rest.stops ?? [];
    const have = stops.some((s) => s?.line?.kind === 'trail' && s.line.slug === route.slug);
    const trail = { slug: route.slug, name: text(route.name) ? route.name : route.slug, status: (route.status ?? 'unknown') as 'unknown', statusLabel: text(route.statusLabel) ? route.statusLabel : 'Unknown' };
    out = { ...rest, stops: have ? stops : [trailStop(trail, undefined, `${day.id}:trail:${route.slug}`), ...stops] };
  } else if (isObject(route) && route.kind === 'mine') {
    // Not found (unreadable, or only on another phone) keeps the field: it is unseen, and dropping it would lose the places for good.
    const found = routes?.find((r) => r?.id === route.id);
    const ends = found && routeEnds(day.id, found);
    if (ends) {
      const [start, end] = ends;
      const between = (rest.stops ?? []).filter((s) => s?.id !== start.id && s?.id !== end.id);
      out = { ...rest, stops: [start, ...between, end] };
    }
  }
  if (trailPoint && out.stops?.some((s) => s?.line?.kind === 'trail' && !s.point)) {
    let filled = false;
    const stops = out.stops.map((s) => {
      const p = s?.line?.kind === 'trail' && !s.point ? trailPoint(s.line.slug) : undefined;
      if (!p) return s;
      filled = true;
      return { ...s, point: { lat: p.lat, lng: p.lng } };
    });
    if (filled) out = { ...out, stops };
  }
  return out;
}

/**
 * A trip in today's shape. `routes` is undefined when the saved routes could not be read. Returns the same object when nothing
 * changed, and never throws: a record it cannot make sense of is kept as it is.
 */
export function normalizeTrip(trip: Trip, routes?: LegacyRoute[], trailPoint?: TrailPoint): Trip {
  if (!isObject(trip) || !Array.isArray(trip.days)) return trip;
  let changed = false;
  const days = trip.days.map((d) => {
    try {
      const next = normalizeDay(d, routes, trailPoint);
      if (next !== d) changed = true;
      return next;
    } catch { return d; }
  });
  return changed ? { ...trip, days } : trip;
}

/** The id in a shared route's link (.../route/<id>), which is what the server deletes it by. */
const linkId = (url: string) => url.split(/[?#]/)[0]!.split('/').filter(Boolean).pop() ?? '';

/** The links among the saved routes, so they can still be stopped after the routes themselves are gone. */
export const sharedLinksOf = (routes: LegacyRoute[]): LegacyLink[] =>
  routes.flatMap((r) => (text(r?.sharedUrl) && linkId(r.sharedUrl) ? [{ id: linkId(r.sharedUrl), url: r.sharedUrl, name: r.name }] : []));
