import { describe, expect, it, vi } from 'vitest';
import { findTrailStart, NO_START, OFFLINE_START } from './trailPlace';

describe('findTrailStart', () => {
  it('uses the offline copy without asking the website', async () => {
    const load = vi.fn();
    expect(await findTrailStart('x', () => ({ lat: 1, lng: 2 }), load)).toEqual({ point: { lat: 1, lng: 2 } });
    expect(load).not.toHaveBeenCalled();
  });
  it('asks the website when the phone has no copy', async () => {
    expect(await findTrailStart('x', () => undefined, async () => ({ location: { lat: 3, lon: 4 } }))).toEqual({ point: { lat: 3, lng: 4 } });
  });
  it('says there is no connection, or no start, instead of failing', async () => {
    expect(await findTrailStart('x', () => undefined, () => Promise.reject({ status: 0 }))).toEqual({ why: OFFLINE_START });
    expect(await findTrailStart('x', () => undefined, async () => ({ location: null }))).toEqual({ why: NO_START });
    expect((await findTrailStart('x', () => undefined, () => Promise.reject(new Error('500')))).why).toMatch(/Try again/);
  });
});
