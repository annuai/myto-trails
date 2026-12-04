import { describe, expect, it, vi } from 'vitest';
import { findMapsUrl, nameFromShare, nameFromMapsUrl, resolveSharedPlace } from './sharedPlace';

const SHORT = 'https://maps.app.goo.gl/AbC123xyz';
const shared = `Cubbon Park\nKasturba Rd, Bengaluru, Karnataka 560001\n${SHORT}`;
const longUrl = 'https://www.google.com/maps/place/Cubbon+Park/@12.9763,77.5929,17z/data=!3d12.9763!4d77.5929';
const reply = (url: string) => vi.fn().mockResolvedValue({ url });

describe('findMapsUrl', () => {
  it('picks the Google Maps link out of the text Maps shares', () => { expect(findMapsUrl(shared)).toBe(SHORT); });
  it('reads long links and the old goo.gl/maps form', () => {
    expect(findMapsUrl(`see ${longUrl} ok`)).toBe(longUrl);
    expect(findMapsUrl('https://goo.gl/maps/xyz')).toBe('https://goo.gl/maps/xyz');
  });
  it('ignores other links and plain text', () => {
    expect(findMapsUrl('https://example.com/maps/place')).toBeUndefined();
    expect(findMapsUrl('Mysuru')).toBeUndefined();
  });
  it('drops punctuation that trails a link in a sentence', () => { expect(findMapsUrl(`Go to ${SHORT}.`)).toBe(SHORT); });
});

describe('names', () => {
  it('takes the first line of shared text as the name, not an address or link', () => {
    expect(nameFromShare(shared)).toBe('Cubbon Park');
    expect(nameFromShare(SHORT)).toBeUndefined();
  });
  it('reads the name from /maps/place/Name/', () => { expect(nameFromMapsUrl(longUrl)).toBe('Cubbon Park'); });
  it('has no name for a coordinate-only link', () => { expect(nameFromMapsUrl('https://www.google.com/maps/@12.9,77.5,15z')).toBeUndefined(); });
});

describe('resolveSharedPlace', () => {
  it('reads coordinates pasted on their own, without any request', async () => {
    const get = vi.fn();
    expect(await resolveSharedPlace('12.9716, 77.5946', get)).toEqual({ point: { lat: 12.9716, lng: 77.5946 } });
    expect(get).not.toHaveBeenCalled();
  });
  it('reads a full link without a request, naming the place', async () => {
    const get = vi.fn();
    expect(await resolveSharedPlace(longUrl, get)).toEqual({ point: { lat: 12.9763, lng: 77.5929 }, name: 'Cubbon Park' });
    expect(get).not.toHaveBeenCalled();
  });
  it('follows a short link and reads the address it lands on', async () => {
    const get = reply(longUrl);
    expect(await resolveSharedPlace(shared, get)).toEqual({ point: { lat: 12.9763, lng: 77.5929 }, name: 'Cubbon Park' });
    expect(get).toHaveBeenCalledWith(SHORT);
  });
  it('prefers the shared name over the one in the address', async () => {
    const r = await resolveSharedPlace(`My spot\n${SHORT}`, reply(longUrl));
    expect(r).toMatchObject({ name: 'My spot' });
  });
  it('asks for a name search when the link lands with no coordinates', async () => {
    const r = await resolveSharedPlace(shared, reply('https://www.google.com/maps/place/Cubbon+Park/data=!4m2!3m1!1s0xabc'));
    expect(r).toEqual({ search: 'Cubbon Park Kasturba Rd, Bengaluru, Karnataka 560001' });
  });
  it('gives up quietly when the link cannot be followed', async () => {
    expect(await resolveSharedPlace(shared, vi.fn().mockRejectedValue(new Error('offline')))).toEqual({ search: 'Cubbon Park Kasturba Rd, Bengaluru, Karnataka 560001' });
    expect(await resolveSharedPlace(SHORT, vi.fn().mockRejectedValue(new Error('offline')))).toBeUndefined();
  });
  it('is undefined for text that is not a place', async () => { expect(await resolveSharedPlace('hello', vi.fn())).toBeUndefined(); });
});
