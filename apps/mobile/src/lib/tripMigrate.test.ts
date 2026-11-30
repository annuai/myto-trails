import { describe, expect, it } from 'vitest';
import { dayTitle, dayTrail } from './tripPlan';
import { normalizeTrip, sharedLinksOf, type LegacyRoute } from './tripMigrate';
import type { Trip } from '@/store/trips';

const route = (over: Partial<LegacyRoute> = {}): LegacyRoute => ({ id: 'r1', name: 'Bengaluru to Madikeri', points: [{ lat: 12.97, lng: 77.59 }, { lat: 12.6, lng: 76.5 }, { lat: 12.42, lng: 75.73 }], distanceKm: 260, createdAt: 1, ...over });
const trail = { kind: 'trail', slug: 'nandi', name: 'Nandi Hills', status: 'good', statusLabel: 'Open' };
const mine = { kind: 'mine', id: 'r1', name: 'Bengaluru to Madikeri' };
const fuel = { id: 's1', name: 'Fuel at Mandya', kind: 'fuel', etaMin: 90 };
/** A trip as it was stored before days held places. */
const old = (...days: unknown[]) => ({ id: 't', name: 'Coorg', rideIds: ['ride'], createdAt: 5, startDate: '2026-12-01', startTime: 360, days }) as unknown as Trip;
const anyDay = (t: Trip, i = 0) => t.days![i] as NonNullable<Trip['days']>[number] & { route?: unknown };

describe('a day that followed a route the rider made', () => {
  it('gets the route\'s start first and end last, around the stops it had', () => {
    const t = normalizeTrip(old({ id: 'd1', note: 'early', route: mine, stops: [fuel] }), [route()]);
    expect(anyDay(t)).not.toHaveProperty('route');
    expect(anyDay(t).note).toBe('early');
    expect(anyDay(t).stops).toEqual([
      { id: 'd1:start:r1', name: 'Bengaluru', kind: 'other', point: { lat: 12.97, lng: 77.59 } },
      fuel,
      { id: 'd1:end:r1', name: 'Madikeri', kind: 'other', point: { lat: 12.42, lng: 75.73 } },
    ]);
    expect(dayTitle(anyDay(t))).toBe('Bengaluru → Madikeri');
  });
  it('names the places after the route when its name is not "A to B"', () => {
    const t = normalizeTrip(old({ id: 'd1', route: mine }), [route({ name: 'Sunday loop' })]);
    expect(anyDay(t).stops!.map((s) => s.name)).toEqual(['Sunday loop start', 'Sunday loop']);
  });
  it('keeps names within the length a stop allows', () => {
    const t = normalizeTrip(old({ id: 'd1', route: mine }), [route({ name: 'x'.repeat(80) })]);
    for (const s of anyDay(t).stops!) expect(s.name.length).toBeLessThanOrEqual(60);
  });
  it('is left exactly as it was when the saved routes could not be read, so a later start can convert it', () => {
    const t = old({ id: 'd1', route: mine, stops: [fuel] });
    expect(normalizeTrip(t, undefined)).toBe(t);
  });
  it('is not thrown away when its route is not on this phone: the phone that has it can still convert it', () => {
    const t = old({ id: 'd1', route: mine, stops: [fuel] });
    expect(normalizeTrip(t, [route({ id: 'other' })])).toBe(t);
  });
  it('is left alone when the saved route has no usable points', () => {
    for (const points of [[], [{ lat: 1, lng: 2 }], [{ lat: Number.NaN, lng: 2 }, { lat: 1, lng: 2 }], undefined as never]) {
      const t = old({ id: 'd1', route: mine });
      expect(normalizeTrip(t, [route({ points })])).toBe(t);
    }
  });
});

describe('a day that followed a trail', () => {
  it('gets the trail as its first place, with its point from the offline copy', () => {
    const t = normalizeTrip(old({ id: 'd1', route: trail, stops: [fuel] }), undefined, (slug) => (slug === 'nandi' ? { lat: 13.37, lng: 77.68 } : undefined));
    expect(anyDay(t)).not.toHaveProperty('route');
    expect(anyDay(t).stops).toEqual([
      { id: 'd1:trail:nandi', name: 'Nandi Hills', kind: 'other', point: { lat: 13.37, lng: 77.68 }, line: { kind: 'trail', slug: 'nandi', status: 'good', statusLabel: 'Open' } },
      fuel,
    ]);
    expect(dayTrail(anyDay(t))).toEqual({ slug: 'nandi', name: 'Nandi Hills', status: 'good', statusLabel: 'Open' });
  });
  it('is converted without a point when there is no offline copy, and gets one later', () => {
    const bare = normalizeTrip(old({ id: 'd1', route: trail }), []);
    expect(anyDay(bare).stops![0]).not.toHaveProperty('point');
    const later = normalizeTrip(bare, [], () => ({ lat: 1, lng: 2 }));
    expect(anyDay(later).stops![0]!.point).toEqual({ lat: 1, lng: 2 });
  });
  it('does not add the same trail twice', () => {
    const once = normalizeTrip(old({ id: 'd1', route: trail }));
    // An older app keeps the stops it does not understand and may still send the day's route.
    const again = normalizeTrip(old({ ...anyDay(once), route: trail }));
    expect(anyDay(again).stops).toEqual(anyDay(once).stops);
  });
});

describe('normalizing in general', () => {
  it('changes nothing, and returns the same object, for a trip already in the new shape or without days', () => {
    const done = normalizeTrip(old({ id: 'd1', route: mine }, { id: 'd2', route: trail }), [route()]);
    expect(normalizeTrip(done, [route()], () => undefined)).toBe(done);
    const undated = { id: 'u', name: 'Old', rideIds: [], createdAt: 1 } as Trip;
    expect(normalizeTrip(undated, [])).toBe(undated);
  });
  it('gives the same ids on every phone', () => {
    const a = normalizeTrip(old({ id: 'd1', route: mine }), [route()]), b = normalizeTrip(old({ id: 'd1', route: mine }), [route()]);
    expect(a).toEqual(b);
  });
  it('keeps everything else about the trip and its days', () => {
    const t = normalizeTrip({ ...old({ id: 'd1', route: trail, future: 1 }, { id: 'd2', stops: [fuel] }), startedAt: 9, extra: 'kept' } as unknown as Trip);
    expect(t).toMatchObject({ id: 't', name: 'Coorg', rideIds: ['ride'], createdAt: 5, startTime: 360, startedAt: 9, extra: 'kept' });
    expect(anyDay(t)).toMatchObject({ future: 1 });
    expect(t.days![1]).toEqual({ id: 'd2', stops: [fuel] });
  });
  it('never throws on a broken record, and leaves what it cannot read', () => {
    for (const bad of [null, 'x', { id: 't', days: 'junk' }, { id: 't', days: [null, 7, { id: 'd', route: 'x' }, { id: 'e', route: { kind: 'later' } }, { id: 'f', route: trail, stops: 'junk' }] }]) {
      expect(() => normalizeTrip(bad as unknown as Trip, [route()])).not.toThrow();
    }
    const odd = { id: 't', days: [{ id: 'f', route: trail, stops: 'junk' }] } as unknown as Trip;
    expect(normalizeTrip(odd)).toBe(odd);
  });
});

describe('links the rider shared', () => {
  it('lists each shared route by the id the server deletes it by', () => {
    expect(sharedLinksOf([route(), route({ id: 'r2', name: 'B', sharedUrl: 'https://x.test/route/abc123?s=1' }), route({ id: 'r3', sharedUrl: '' })]))
      .toEqual([{ id: 'abc123', url: 'https://x.test/route/abc123?s=1', name: 'B' }]);
  });
});
