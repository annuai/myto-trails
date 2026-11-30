import { describe, expect, it } from 'vitest';
import { blendPuck, haloR0, haloShown, puckData } from './puck';

describe('blendPuck', () => {
  const from = { lat: 10, lng: 20, heading: 350 }, to = { lat: 11, lng: 22, heading: 10 };
  it('moves part of the way between two fixes, as the camera does', () => {
    expect(blendPuck(from, to, 0.5)).toMatchObject({ lat: 10.5, lng: 21 });
  });
  it('turns the short way round across north', () => {
    expect(blendPuck(from, to, 0.5).heading).toBe(0);
  });
  it('ends exactly on the new fix, and never runs past it', () => {
    expect(blendPuck(from, to, 1.7)).toEqual(to);
  });
  it('takes a heading at once when there was none before', () => {
    expect(blendPuck({ lat: 10, lng: 20 }, to, 0.1).heading).toBe(10);
  });
});

describe('puckData', () => {
  it('is empty until there is a position', () => expect(puckData(undefined).features).toEqual([]));
  it('sits on the coordinates, with the heading only when it is known', () => {
    expect(puckData({ lat: 1, lng: 2 }).features[0]).toMatchObject({ geometry: { coordinates: [2, 1] }, properties: {} });
    expect(puckData({ lat: 1, lng: 2, heading: 90 }).features[0]!.properties).toEqual({ heading: 90 });
  });
});

// Bug: a red ring of one fixed size sat round the rider all the time, saying nothing about how far off the position might be.
describe('the accuracy halo', () => {
  it('shows only when the fix is worse than 25 m, and stays until it is better than 15 m', () => {
    expect(haloShown(false, 25)).toBe(false);
    expect(haloShown(false, 26)).toBe(true);
    expect(haloShown(true, 20)).toBe(true);
    expect(haloShown(false, 20)).toBe(false);
    expect(haloShown(true, 14)).toBe(false);
    expect(haloShown(true, undefined)).toBe(false);
  });
  it('is as wide as the accuracy on the ground: pixels at zoom 0, where the world is 512 pixels round', () => {
    expect(haloR0(40_075_016.686 / 512, 0)).toBeCloseTo(1, 6);
    // Towards the poles the map is stretched, so the same metres take more pixels.
    expect(haloR0(100, 60)).toBeCloseTo(2 * haloR0(100, 0), 9);
  });
  it('gives the map a radius only when the pointer carries an accuracy', () => {
    expect(puckData({ lat: 1, lng: 2, accM: 40 }).features[0]!.properties).toEqual({ r0: haloR0(40, 1) });
    expect(puckData({ lat: 1, lng: 2 }).features[0]!.properties).toEqual({});
  });
  it('grows and shrinks along the glide between two fixes', () => {
    expect(blendPuck({ lat: 1, lng: 2, accM: 30 }, { lat: 1, lng: 2, accM: 50 }, 0.5).accM).toBe(40);
    expect(blendPuck({ lat: 1, lng: 2 }, { lat: 1, lng: 2, accM: 50 }, 0.5).accM).toBe(50);
    expect(blendPuck({ lat: 1, lng: 2, accM: 30 }, { lat: 1, lng: 2 }, 0.5).accM).toBeUndefined();
  });
});
