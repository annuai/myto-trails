import { describe, expect, it, vi } from 'vitest';
import { openSharedPlace, searchSteps } from './openSharedPlace';

const spot = { lat: 12.8669, lng: 77.3344 };

describe('openSharedPlace', () => {
  it('asks how to get to a spot the link points at', async () => {
    const ask = vi.fn();
    expect(await openSharedPlace('link', { resolve: async () => ({ point: spot, name: 'Dam' }), ask })).toEqual({ result: 'asked' });
    expect(ask).toHaveBeenCalledWith(spot, 'Dam');
  });
  it('searches a named place and asks for the first hit', async () => {
    const ask = vi.fn();
    const search = vi.fn().mockResolvedValue({ point: spot, name: 'Manchanabele' });
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'Manchanabele, Karnataka 562128' }), search, ask })).toEqual({ result: 'asked' });
    expect(search).toHaveBeenCalledWith('Manchanabele, Karnataka 562128');
    expect(ask).toHaveBeenCalledWith(spot, 'Manchanabele');
  });
  it('fails when the share is no place or the search finds nothing', async () => {
    const ask = vi.fn();
    expect(await openSharedPlace('hello', { resolve: async () => undefined, ask })).toEqual({ result: 'failed', searched: undefined });
    expect(await openSharedPlace('link', { resolve: () => Promise.reject(new Error('offline')), ask })).toEqual({ result: 'failed', searched: undefined });
    expect(ask).not.toHaveBeenCalled();
  });
  it('says what it searched for when the link was read but nothing was found', async () => {
    const ask = vi.fn();
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'Nowhere' }), search: async () => undefined, ask })).toEqual({ result: 'failed', searched: 'Nowhere' });
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'Nowhere' }), search: () => Promise.reject(new Error('offline')), ask })).toEqual({ result: 'failed', searched: 'Nowhere' });
    expect(ask).not.toHaveBeenCalled();
  });
  it('falls back to the area when the place itself is not in our search, and says the spot is approximate', async () => {
    const ask = vi.fn();
    const search = vi.fn(async (q: string) => (q === 'Manchanabele, Karnataka 562128' ? { point: spot, name: 'Manchanabele' } : undefined));
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'Ravi Farmhouse, Manchanabele, Karnataka 562128' }), search, ask })).toEqual({ result: 'asked' });
    expect(search.mock.calls.map((c) => c[0])).toEqual(['Ravi Farmhouse, Manchanabele, Karnataka 562128', 'Manchanabele, Karnataka 562128']);
    expect(ask).toHaveBeenCalledWith(spot, 'Ravi Farmhouse (near Manchanabele)');
  });
  it('lets a newer share answer instead of an older, slower one', async () => {
    const ask = vi.fn();
    let finishOld!: (v: { point: typeof spot; name: string }) => void;
    const old = openSharedPlace('old', { resolve: () => new Promise((r) => { finishOld = r; }), ask });
    const fresh = openSharedPlace('new', { resolve: async () => ({ point: spot, name: 'New' }), ask });
    expect(await fresh).toEqual({ result: 'asked' });
    finishOld({ point: { lat: 1, lng: 1 }, name: 'Old' });
    expect(await old).toEqual({ result: 'stale' });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(spot, 'New');
  });
});

describe('searchSteps', () => {
  it('drops the most specific part each time, then tries the postcode', () => {
    expect(searchSteps('Ravi Farmhouse, Manchanabele, Karnataka 562128')).toEqual(['Ravi Farmhouse, Manchanabele, Karnataka 562128', 'Manchanabele, Karnataka 562128', 'Karnataka 562128', '562128']);
  });
  it('never widens to a bare state or country, which would send the rider hundreds of km off', () => {
    expect(searchSteps('Ravi Farmhouse, Hassan, Karnataka, India')).toEqual(['Ravi Farmhouse, Hassan, Karnataka, India', 'Hassan, Karnataka, India']);
    expect(searchSteps('Nandi Hills')).toEqual(['Nandi Hills']);
  });
});
