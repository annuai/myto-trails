import { describe, expect, it, vi } from 'vitest';
import { openSharedPlace, searchSteps } from './openSharedPlace';
import { decodePlusCode } from './plusCode';

const spot = { lat: 12.8669, lng: 77.3344 };

describe('openSharedPlace', () => {
  it('asks how to get to a spot the link points at', async () => {
    const ask = vi.fn();
    expect(await openSharedPlace('link', { resolve: async () => ({ point: spot, name: 'Dam' }), ask })).toEqual({ result: 'asked' });
    expect(ask).toHaveBeenCalledWith(spot, 'Dam');
  });
  it('searches a named place and asks for the first hit', async () => {
    const ask = vi.fn();
    const search = vi.fn().mockResolvedValue({ point: spot, name: 'Karnataka' });
    const near = vi.fn().mockResolvedValue({ point: spot, name: 'Manchanabele' });
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'Manchanabele, Karnataka 562128' }), search, near, ask })).toEqual({ result: 'asked' });
    expect(search).toHaveBeenCalledWith('Karnataka 562128');
    expect(near).toHaveBeenCalledWith('Manchanabele', spot, 5);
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
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'Ravi Farmhouse, Manchanabele, Karnataka 562128' }), search, near: async () => undefined, ask })).toEqual({ result: 'asked' });
    expect(search.mock.calls.map((c) => c[0])).toEqual(['Manchanabele, Karnataka 562128']);
    expect(ask).toHaveBeenCalledWith(spot, 'Ravi Farmhouse (near Manchanabele)');
  });
  // 2026-12-06: a name searched on its own landed on a same-named place far away. The address now fixes where to look; a hit outside that area is never taken.
  it('never takes a same-named place from outside the address area: the address point is used instead', async () => {
    const ask = vi.fn();
    const area = { lat: 12.97, lng: 77.59 };
    const search = vi.fn(async () => ({ point: area, name: 'Bengaluru' }));
    const near = vi.fn(async () => undefined); // the only "Cubbon Park" is not within 5 km of the address
    await openSharedPlace('link', { resolve: async () => ({ search: 'Cubbon Park, Bengaluru, Karnataka 560001' }), search, near, ask });
    expect(ask).toHaveBeenCalledWith(area, 'Cubbon Park (near Bengaluru)');
    expect(search).not.toHaveBeenCalledWith('Cubbon Park, Bengaluru, Karnataka 560001');
  });
  it('goes to the exact spot of a Plus Code, restored around the town named after it', async () => {
    const ask = vi.fn();
    const town = { lat: 12.8819, lng: 77.3522 };
    const search = vi.fn(async (q: string) => (q === 'Chikkanahalli, Karnataka 560062' ? { point: town, name: 'Chikkanahalli' } : undefined));
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'V9M4 M7W Jnanakshi Layout Park, Chikkanahalli, Karnataka 560062' }), search, ask })).toEqual({ result: 'asked' });
    expect(ask).toHaveBeenCalledWith(decodePlusCode('7J4VV9M4+M7W'), 'Jnanakshi Layout Park');
  });
  it('takes the town and state as the reference when there is no postcode', async () => {
    const ask = vi.fn();
    const search = vi.fn(async (q: string) => (q === 'Chikkanahalli, Karnataka' ? { point: { lat: 12.8819, lng: 77.3522 }, name: 'Chikkanahalli' } : undefined));
    expect(await openSharedPlace('link', { resolve: async () => ({ search: 'V9M4 M7W Jnanakshi Layout Park, Chikkanahalli, Karnataka' }), search, ask })).toEqual({ result: 'asked' });
    expect(ask).toHaveBeenCalledWith(decodePlusCode('7J4VV9M4+M7W'), 'Jnanakshi Layout Park');
  });
  it('needs no search for a full Plus Code', async () => {
    const ask = vi.fn();
    const search = vi.fn();
    expect(await openSharedPlace('link', { resolve: async () => ({ search: '7J4VV9M4+M7W' }), search, ask })).toEqual({ result: 'asked' });
    expect(search).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledWith(decodePlusCode('7J4VV9M4+M7W'), '7J4VV9M4+M7W');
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
