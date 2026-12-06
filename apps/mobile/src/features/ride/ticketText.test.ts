import { describe, expect, it } from 'vitest';
import type { Ride } from '@/store/rides';
import { ticketNumber, ticketText } from './ticketText';

const at = (h: number, m: number, day = 3) => new Date(2026, 11, day, h, m).getTime();
const ride = (id: string, startedAt: number, extra: Partial<Ride> = {}): Ride => ({ id, name: id, startedAt, durationSec: 14 * 60, distanceKm: 7.1, maxKmh: 71.4, points: [], waypoints: [], ...extra });

describe('ride ticket', () => {
  const rides = [ride('c', at(18, 42)), ride('sample', at(9, 0), { sample: true }), ride('b', at(9, 0, 2)), ride('sim', at(8, 0, 1), { simulated: true }), ride('a', at(7, 0, 1))];
  it('numbers real rides from the first, and leaves samples and simulated rides unnumbered', () => {
    expect(ticketNumber(rides[0]!, rides)).toBe(3);
    expect(ticketNumber(rides[4]!, rides)).toBe(1);
    expect(ticketNumber(rides[1]!, rides)).toBeUndefined();
    expect(ticketNumber(rides[3]!, rides)).toBeUndefined();
  });
  it('prints the date and start, when it was out (pauses included) and the numbers', () => {
    const t = ticketText(ride('c', at(18, 42), { pausedSec: 120 }), rides);
    expect(t.stamp).toBe('3 Dec · 18:42');
    expect(t.serial).toBe('No. 0003');
    expect(t.lines.map((l) => l.label)).toEqual(['Out', 'Time', 'Distance', 'Top speed']);
    expect(t.lines[0]!.value).toBe('18:42 → 18:58');
    expect(t.lines[3]!.value).toMatch(/^71\s?km\/h$/);
  });
});
