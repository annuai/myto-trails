import { describe, expect, it } from 'vitest';
import { sunArrival, sunArrivalText, sunEvents } from './sunTimes';

const BLR = { lat: 12.9716, lng: 77.5946 };
const noon = Date.UTC(2026, 11, 6, 6, 0); // 2026-12-06 11:30 IST

describe('sunEvents', () => {
  it('puts a Bengaluru December day near 06:25 and 17:50 IST', () => {
    const { rise, set } = sunEvents(BLR, noon);
    const ist = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(11, 16);
    expect(ist(rise!) >= '06:15' && ist(rise!) <= '06:40').toBe(true);
    expect(ist(set!) >= '17:40' && ist(set!) <= '18:05').toBe(true);
  });
  it('has none in polar night', () => { expect(sunEvents({ lat: 80, lng: 0 }, Date.UTC(2026, 11, 21, 12))).toEqual({}); });
});

describe('sunArrival', () => {
  const { set } = sunEvents(BLR, noon);
  it('says nothing when arriving at midday', () => { expect(sunArrival(noon, BLR)).toBeUndefined(); });
  it('reports minutes before and after, and "at" within a minute', () => {
    expect(sunArrival(set! - 6 * 60_000, BLR)).toEqual({ event: 'sunset', minutes: -6 });
    expect(sunArrival(set! + 10 * 60_000, BLR)).toEqual({ event: 'sunset', minutes: 10 });
    expect(sunArrivalText({ event: 'sunset', minutes: 0 })).toBe('You will reach it at sunset');
    expect(sunArrivalText({ event: 'sunrise', minutes: -6 })).toBe('You will reach it 6 min before sunrise');
  });
  it('stays hidden just outside the window', () => { expect(sunArrival(set! + 12 * 60_000, BLR)).toBeUndefined(); });
});
