import { beforeEach, describe, expect, it, vi } from 'vitest';

const w = vi.hoisted(() => ({
  view: { active: false, stops: [] as unknown[] },
  trails: { nextTrip: { slug: 't' } as { slug: string } | undefined, offline: { t: { route: { line: [[77, 12], [78, 13]] } } } as Record<string, unknown> },
}));
vi.mock('@/store/legs', () => ({ legView: () => w.view }));
vi.mock('@/store/trails', () => ({ useTrailStore: { getState: () => w.trails } }));

import { followedRouteEnd, lineEnd } from './followedRouteEnd';

describe('followedRouteEnd', () => {
  beforeEach(() => { w.view = { active: false, stops: [] }; });

  it('is the end of the trail being followed on a ride without legs', () => {
    expect(followedRouteEnd()).toEqual({ lat: 13, lng: 78 });
  });
  it("is the day's last place on a ride with legs, passing over pass-through places", () => {
    w.view = { active: true, stops: [{ id: 'a', point: { lat: 1, lng: 1 } }, { id: 'b', point: { lat: 2, lng: 2 } }, { id: 'c', point: { lat: 3, lng: 3 }, via: true }, { id: 'd' }] };
    expect(followedRouteEnd()).toEqual({ lat: 2, lng: 2 });
  });
  // A lone trail's place sits at its start: judging arrival there would close a check-in as the ride begins.
  it('is the end of the line when the last place carries one', () => {
    w.view = { active: true, stops: [{ id: 'a', point: { lat: 12, lng: 77 }, line: { kind: 'trail', slug: 't' } }] };
    expect(followedRouteEnd()).toEqual({ lat: 13, lng: 78 });
    expect(lineEnd({ line: { kind: 'gpx', points: [[1, 1], [4, 5]], distanceKm: 1 } })).toEqual({ lat: 4, lng: 5 });
    expect(lineEnd({ line: { kind: 'trail', slug: 'unsaved', status: 'unknown', statusLabel: '' } })).toBeUndefined();
  });
});
