import { describe, expect, it } from 'vitest';
import { addRecent, matchRecents, MAX_RECENTS, recentSub, type RecentPlace } from './recentPlaces';

const palace = { name: 'Mysore Palace', detail: 'Mysuru, Karnataka', lat: 12.3052, lng: 76.6552, from: 'search' as const };

describe('recent places', () => {
  it('puts the newest on top', () => {
    const a = addRecent([], palace, 1);
    const b = addRecent(a, { name: 'Nandi Hills', lat: 13.37, lng: 77.68, from: 'lost' }, 2);
    expect(b.map((r) => r.name)).toEqual(['Nandi Hills', 'Mysore Palace']);
  });
  it('moves a place found again to the top instead of repeating it', () => {
    let l = addRecent([], palace, 1);
    l = addRecent(l, { name: 'Nandi Hills', lat: 13.37, lng: 77.68, from: 'search' }, 2);
    l = addRecent(l, { ...palace, name: 'Amba Vilas', lat: palace.lat + 0.0002, from: 'maps' }, 3);
    expect(l.map((r) => r.name)).toEqual(['Amba Vilas', 'Nandi Hills']);
    expect(l[0].at).toBe(3);
  });
  it('treats the same name a little way off as the same place, but not far away', () => {
    let l = addRecent([], palace, 1);
    l = addRecent(l, { ...palace, lat: palace.lat + 0.005 }, 2); // ~550 m
    expect(l).toHaveLength(1);
    l = addRecent(l, { ...palace, lat: palace.lat + 1 }, 3);
    expect(l).toHaveLength(2);
  });
  it(`keeps at most ${MAX_RECENTS}`, () => {
    let l: RecentPlace[] = [];
    for (let i = 0; i < MAX_RECENTS + 5; i++) l = addRecent(l, { name: `P${i}`, lat: i, lng: i, from: 'search' }, i);
    expect(l).toHaveLength(MAX_RECENTS);
    expect(l[0].name).toBe(`P${MAX_RECENTS + 4}`);
  });
  it('ignores a coordinate that is not real or a place with no name', () => {
    expect(addRecent([], { ...palace, lat: NaN }, 1)).toEqual([]);
    expect(addRecent([], { ...palace, lat: 120 }, 1)).toEqual([]);
    expect(addRecent([], { ...palace, name: '  ' }, 1)).toEqual([]);
  });
  it('matches every typed word against name and detail', () => {
    const l = addRecent(addRecent([], palace, 1), { name: 'Nandi Hills', detail: 'Chikkaballapur', lat: 13.37, lng: 77.68, from: 'search' }, 2);
    expect(matchRecents(l, 'mys pal', 3).map((r) => r.name)).toEqual(['Mysore Palace']);
    expect(matchRecents(l, 'karnataka', 3).map((r) => r.name)).toEqual(['Mysore Palace']);
    expect(matchRecents(l, 'goa', 3)).toEqual([]);
    expect(matchRecents(l, '  ', 3)).toEqual([]);
  });
  it('says where a place came from when it has no detail', () => {
    expect(recentSub({ name: 'X', lat: 1, lng: 1, at: 1, from: 'maps' })).toBe('From Google Maps');
    expect(recentSub({ ...palace, at: 1 })).toBe('Mysuru, Karnataka');
  });
});
