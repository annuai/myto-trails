import { describe, expect, it } from 'vitest';
import { decodePlusCode, findPlusCode, recoverPlusCode } from './plusCode';

const near = (a: { lat: number; lng: number } | undefined, lat: number, lng: number) => {
  expect(a).toBeDefined();
  expect(a!.lat).toBeCloseTo(lat, 6);
  expect(a!.lng).toBeCloseTo(lng, 6);
};

describe('decodePlusCode', () => {
  // The spec's own example (Zurich): 8FVC9G8F+6X is the cell 47.3655 to 47.365625 by 8.524875 to 8.525.
  it('gives the centre of a full code', () => { near(decodePlusCode('8FVC9G8F+6X'), 47.3655625, 8.5249375); });
  // Spec decoding vector: lat 47.365575 to 47.3656, lng 8.52496875 to 8.525.
  it('reads the grid digits past ten', () => { near(decodePlusCode('8FVC9G8F+6XQ'), 47.3655875, 8.524984375); });
  it('rejects letters outside the code alphabet', () => { expect(decodePlusCode('8FVC9G8F+6A')).toBeUndefined(); });
});

describe('recoverPlusCode', () => {
  it('restores a short code from a reference within about 50 km', () => {
    near(recoverPlusCode('9G8F+6X', { lat: 47.4, lng: 8.6 }), 47.3655625, 8.5249375);
    near(recoverPlusCode('9G8F+6X', { lat: 47.0, lng: 8.2 }), 47.3655625, 8.5249375);
  });
  it('steps across a cell edge when the spot and the town sit either side of it', () => {
    // 12.99 N is in the 12-13 degree cell; a town at 13.2 N pads it into the 13-14 cell, a whole degree off, unless recovery steps back.
    const full = decodePlusCode('7J4VXXXX+22')!;
    const short = '7J4VXXXX+22'.slice(4);
    near(recoverPlusCode(short, { lat: full.lat + 0.3, lng: full.lng + 0.3 }), full.lat, full.lng);
    near(recoverPlusCode(short, { lat: full.lat - 0.3, lng: full.lng - 0.3 }), full.lat, full.lng);
  });
  it('refuses a code that is not short in the usual way', () => { expect(recoverPlusCode('9G8+6X', { lat: 0, lng: 0 })).toBeUndefined(); });
});

describe('findPlusCode', () => {
  it('finds a short code Google wrote with a space inside ?q=, and keeps the place words', () => {
    expect(findPlusCode('V9M4 M7W Jnanakshi Layout Park, Chikkanahalli, Karnataka 560062')).toEqual({ code: 'V9M4+M7W', full: false, rest: 'Jnanakshi Layout Park, Chikkanahalli, Karnataka 560062' });
  });
  it('finds a full code with its plus', () => { expect(findPlusCode('7J4VV9M4+M7W')).toEqual({ code: '7J4VV9M4+M7W', full: true, rest: '' }); });
  it('does not read two ordinary words as a code', () => {
    expect(findPlusCode('Cubbon Park, Kasturba Rd')).toBeUndefined();
    expect(findPlusCode('WXRV CFG Road')).toBeUndefined();
  });
});
