import { describe, expect, it } from 'vitest';
import { TERRAINS } from '../../apps/mobile/src/lib/getLost/terrains';
import { buildLists, matchesFilter, osmiumExpressions, placeOf } from './getLostPlaces';

const pt = (lng: number, lat: number) => ({ type: 'Point', coordinates: [lng, lat] });
const feature = (type: string, id: number, tags: Record<string, string>, geometry: { type: string; coordinates: unknown } = pt(77, 13)) =>
  ({ properties: { '@type': type, '@id': id, ...tags }, geometry });
const regions = [{ id: 'a', bbox: [76, 12, 78, 14] as [number, number, number, number] }, { id: 'b', bbox: [76.9, 12.9, 80, 15] as [number, number, number, number] }];

describe('Get lost place lists', () => {
  it('reads the same filters the app asks Overpass with', () => {
    const lake = TERRAINS.find((t) => t.id === 'lakes')!.filters[0]!;
    expect(matchesFilter({ natural: 'water', water: 'reservoir', name: 'KRS' }, lake)).toBe(true);
    expect(matchesFilter({ natural: 'water', water: 'pond', name: 'Pond' }, lake)).toBe(false);
    expect(matchesFilter({ natural: 'water', water: 'lake' }, lake)).toBe(false); // unnamed
  });
  it('pre-filters with osmium on each filter\'s first key=value', () => {
    expect(osmiumExpressions(TERRAINS)).toContain('nwr/natural=water');
    expect(osmiumExpressions(TERRAINS)).toContain('nwr/waterway=river');
  });
  it('places a river on its water and an area at its centre', () => {
    expect(placeOf({ type: 'LineString', coordinates: [[0, 0], [5, 9], [10, 0]] })).toEqual({ lat: 9, lng: 5 });
    expect(placeOf({ type: 'MultiPolygon', coordinates: [[[[0, 0], [2, 0], [2, 4], [0, 0]]]] })).toEqual({ lat: 2, lng: 1 });
  });
  it('puts a place in every region holding it, once per river name nearby, with Overpass ids', () => {
    const lists = buildLists([
      feature('node', 1, { natural: 'peak', name: 'Nandi' }),
      feature('way', 2, { waterway: 'river', name: 'Kaveri' }, pt(76.5, 12.5)),
      feature('way', 3, { waterway: 'river', name: 'Kaveri' }, pt(76.51, 12.51)),
      feature('node', 4, { natural: 'peak' }),
    ], regions, TERRAINS);
    expect(lists.get('a')).toEqual([['node/1', 'Nandi', 13, 77, 'hills'], ['way/2', 'Kaveri', 12.5, 76.5, 'river']]);
    expect(lists.get('b')).toEqual([['node/1', 'Nandi', 13, 77, 'hills']]);
  });
});
