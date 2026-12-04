import { describe, expect, it, vi } from 'vitest';
import { openSharedPlace } from './openSharedPlace';

const spot = { lat: 12.8669, lng: 77.3344 };

describe('openSharedPlace', () => {
  it('asks how to get to a spot the link points at', async () => {
    const ask = vi.fn();
    expect(await openSharedPlace('link', { resolve: async () => ({ point: spot, name: 'Dam' }), ask })).toBe('asked');
    expect(ask).toHaveBeenCalledWith(spot, 'Dam');
  });
  it('searches a named place and asks for the first hit', async () => {
    const ask = vi.fn();
    const search = vi.fn().mockResolvedValue({ point: spot, name: 'Manchanabele' });
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'Manchanabele, Karnataka 562128' }), search, ask })).toBe('asked');
    expect(search).toHaveBeenCalledWith('Manchanabele, Karnataka 562128');
    expect(ask).toHaveBeenCalledWith(spot, 'Manchanabele');
  });
  it('fails when the share is no place or the search finds nothing', async () => {
    const ask = vi.fn();
    expect(await openSharedPlace('hello', { resolve: async () => undefined, ask })).toBe('failed');
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'x' }), search: async () => undefined, ask })).toBe('failed');
    expect(await openSharedPlace('link', { resolve: () => Promise.reject(new Error('offline')), ask })).toBe('failed');
    expect(ask).not.toHaveBeenCalled();
  });
  it('lets a newer share answer instead of an older, slower one', async () => {
    const ask = vi.fn();
    let finishOld!: (v: { point: typeof spot; name: string }) => void;
    const old = openSharedPlace('old', { resolve: () => new Promise((r) => { finishOld = r; }), ask });
    const fresh = openSharedPlace('new', { resolve: async () => ({ point: spot, name: 'New' }), ask });
    expect(await fresh).toBe('asked');
    finishOld({ point: { lat: 1, lng: 1 }, name: 'Old' });
    expect(await old).toBe('stale');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(spot, 'New');
  });
});
