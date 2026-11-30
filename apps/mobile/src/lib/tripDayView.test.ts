import { describe, expect, it } from 'vitest';
import { daySummary, needsSpot, needsTrailStart, patchStop, placeDetail } from './tripDayView';
import { trailStop, type TripStop } from './tripStops';

const s = (name: string, more: Partial<TripStop> = {}): TripStop => ({ id: name, name, kind: 'other', point: { lat: 1, lng: 2 }, ...more });
const trail = (point?: TripStop['point']) => trailStop({ slug: 'x', name: 'X', status: 'good', statusLabel: 'Open' }, point, 'x');

describe('what a place says', () => {
  it('names its kind and where it is', () => {
    expect(placeDetail(s('a', { kind: 'fuel', detail: 'Kodagu' }))).toBe('Fuel · Kodagu');
    expect(placeDetail(s('a'))).toBe('Place');
  });
  it('says when a place is not on the map, and offers to find it', () => {
    const named = s('a', { point: undefined, kind: 'food' });
    expect(placeDetail(named)).toBe('Not on the map yet');
    expect(needsSpot(named)).toBe(true);
    expect(needsSpot(s('a'))).toBe(false);
  });
  it('says what a trail is waiting for, which is its start and not a search by name', () => {
    expect(placeDetail(trail())).toBe('Trail · Start not known yet');
    expect(placeDetail(trail(), true)).toBe('Trail · Finding the start…');
    expect(placeDetail(trail({ lat: 1, lng: 2 }))).toBe('Trail');
    expect(needsTrailStart(trail())).toBe(true);
    expect(needsSpot(trail())).toBe(false);
  });
  it('gives a GPX track its length', () => {
    expect(placeDetail(s('a', { line: { kind: 'gpx', points: [[1, 2], [1, 3]], distanceKm: 42 } }))).toMatch(/^GPX track · 42/);
  });
});

describe('a day row', () => {
  it('shows the first and last place, the count and the note', () => {
    expect(daySummary({ id: 'd', note: 'early', stops: [s('Bengaluru'), s('Hunsur', { via: true }), s('Coorg')] })).toBe('Bengaluru → Coorg · 3 places · early');
    expect(daySummary({ id: 'd', stops: [s('Coorg')] })).toBe('Coorg');
  });
  it('asks for places only when there are none', () => {
    expect(daySummary({ id: 'd' })).toBe('Add places');
    expect(daySummary({ id: 'd', stops: [s('Ghat road', { via: true })] })).toBe('1 place');
  });
});

describe('patchStop', () => {
  it('changes one place and leaves a removed one gone', () => {
    const list = [s('a'), s('b')];
    expect(patchStop(list, 'b', { name: 'B' }).map((x) => x.name)).toEqual(['a', 'B']);
    expect(patchStop(list, 'gone', { name: 'B' })).toEqual(list);
  });
});
