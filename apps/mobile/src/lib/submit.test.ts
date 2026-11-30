import { describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => ({ gpx: '' }));
vi.mock('@/api/client', () => ({
  ApiFailure: class extends Error {},
  api: async (path: string) => (path === '/uploads' ? { uploadId: 'u', target: { url: 'https://files.test/u', method: 'PUT', headers: {} } } : { id: 's', slug: 'trail', status: 'ready' }),
}));
vi.mock('@/api/config', () => ({ SITE_BASE: 'https://site.test' }));

import { submitRide, type RideSubmission } from './submit';

describe('submitRide', () => {
  // A trip day's arrivals are waypoints named with the rider's own place names, and a submitted trail is public.
  it('never sends a waypoint that records a trip day place', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => { sent.gpx = init.body; return { ok: true }; });
    const s = {
      clientId: 'c', name: 'Loop', summary: 's', state: 'ka', district: 'd', nearestTown: 't', difficulty: 'easy', terrain: [], routeShape: 'loop', accessClass: 'unknown', basis: 'none', evidence: '', permissionInstructions: '',
      points: [{ lat: 12, lng: 77 }, { lat: 12.1, lng: 77.1 }],
      waypoints: [
        { name: 'Water crossing', lat: 12.05, lng: 77.05 },
        { name: "Ravi's house", lat: 12.06, lng: 77.06, stopId: 'a', leg: 'arrived' },
        { name: 'Ex office', lat: 12.07, lng: 77.07, stopId: 'b', leg: 'skipped' },
      ],
    } as RideSubmission;
    await submitRide('token', s);
    vi.unstubAllGlobals();
    expect(sent.gpx).toContain('Water crossing');
    expect(sent.gpx).not.toContain('Ravi');
    expect(sent.gpx).not.toContain('Ex office');
  });
});
