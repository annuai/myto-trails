import { describe, expect, it } from 'vitest';
import { buildGpx } from './gpx';
import { gpxStop, MAX_LINE_POINTS, MAX_TRIP_BYTES, tripHasRoomFor } from './gpxStop';
import type { Trip } from '@/store/trips';

/** A winding track of `n` points going north from Bengaluru, about 11 m apart. */
const track = (n: number) => Array.from({ length: n }, (_, i) => ({ lat: 12.9 + i * 0.0001, lng: 77.5 + Math.sin(i / 7) * 0.001 }));
const trip = (stops: Trip['days'] extends (infer D)[] | undefined ? D : never): Trip => ({ id: 't', name: 'Trip', rideIds: [], createdAt: 0, days: [stops] });

describe('gpxStop', () => {
  it('puts the place at the start of the track, carrying a thinned line and the whole length', () => {
    const s = gpxStop(buildGpx('Coorg loop', track(5000)), 'x.gpx', 'p');
    expect(s).toMatchObject({ id: 'p', name: 'Coorg loop', kind: 'other', point: { lat: 12.9, lng: 77.5 } });
    if (s.line?.kind !== 'gpx') throw new Error('no line');
    expect(s.line.points).toHaveLength(MAX_LINE_POINTS);
    expect(s.line.points[0]).toEqual([12.9, 77.5]);
    // 4999 steps of at least 11 m: the length before thinning.
    expect(s.line.distanceKm).toBeGreaterThan(55);
  });
  it('takes the file name when the track has none', () => {
    const xml = '<gpx><trk><trkseg><trkpt lat="1" lon="2"/><trkpt lat="1.1" lon="2"/></trkseg></trk></gpx>';
    expect(gpxStop(xml, 'Hill road.GPX', 'p').name).toBe('Hill road');
    expect(gpxStop(xml, undefined, 'p').name).toBe('GPX track');
  });
  it('refuses a file with no route, in plain words', () => {
    expect(() => gpxStop('<gpx></gpx>', 'a.gpx', 'p')).toThrow('There is no route in this file.');
  });
  it('lets a first track into a trip, and refuses one that would make the trip too big to sync', () => {
    const line = gpxStop(buildGpx('a', track(5000)), undefined, 'a');
    expect(tripHasRoomFor(trip({ id: 'd' }), 'd', line)).toBe(true);
    let full = trip({ id: 'd' });
    let n = 0;
    while (tripHasRoomFor(full, 'd', line)) { full = trip({ id: 'd', stops: [...(full.days![0]!.stops ?? []), { ...line, id: `${n++}` }] }); }
    expect(n).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(full).length).toBeLessThanOrEqual(MAX_TRIP_BYTES);
  });
});
