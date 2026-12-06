import { describe, expect, it } from 'vitest';
import type { Ride } from '@/store/rides';
import { riddenSummary } from './riddenSummary';

const ride = (km: number, at: number, extra: Partial<Ride> = {}): Ride => ({ id: `${at}`, name: '', startedAt: at, durationSec: 60, distanceKm: km, maxKmh: 0, points: [], waypoints: [], ...extra });

describe('riddenSummary', () => {
  it('counts only real rides, so the sample and simulator rides still show the first-ride state', () => {
    expect(riddenSummary([ride(40, 1, { sample: true }), ride(30, 2, { simulated: true })]).count).toBe(0);
  });
  it('adds up the distance, finds the longest ride and says when riding began', () => {
    const s = riddenSummary([ride(64, Date.UTC(2026, 4, 2)), ride(312, Date.UTC(2026, 2, 8)), ride(5, 3, { sample: true })]);
    expect(s).toMatchObject({ km: 376, longest: 312, count: 2, rides: '2 rides' });
    expect(s.since).toMatch(/2026/);
  });
  it('says ride, not rides, for one', () => {
    expect(riddenSummary([ride(10, 1)]).rides).toBe('1 ride');
  });
});
