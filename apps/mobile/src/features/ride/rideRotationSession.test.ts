import { describe, expect, it } from 'vitest';
import type { Side, Vector } from '@/lib/rideOrientation';
import { startRideRotation, type RotationPhone } from './rideRotationSession';

/** A phone whose answers arrive when the test says so, with a record of what was asked of it. */
function phone(over: { autoRotate?: boolean; active?: boolean } = {}) {
  const log: string[] = [];
  const waiting: ((s: Side) => void)[] = [];
  let sample: ((v: Vector & { t: number }) => void) | undefined;
  let rotate: ((on: boolean) => void) | undefined;
  let app: ((active: boolean) => void) | undefined;
  let auto = over.autoRotate ?? true;
  let active = over.active ?? true;
  const io: RotationPhone = {
    appActive: () => active,
    onAppActive: (f) => { app = f; return () => { app = undefined; }; },
    autoRotate: () => auto,
    onAutoRotate: (f) => { rotate = f; return () => { rotate = undefined; }; },
    side: () => new Promise((r) => waiting.push(r)),
    lock: async (s) => { log.push(s); },
    unlock: async () => { log.push('unlock'); },
    samples: (f) => { sample = f; return () => { sample = undefined; }; },
  };
  return {
    io, log,
    async answer(s: Side = 'PORTRAIT_UP') { waiting.shift()!(s); await Promise.resolve(); },
    /** Holds the phone on its right side for `ms`. */
    hold(ms: number, from = 0) { for (let t = from; t <= from + ms; t += 100) sample?.({ t, x: 1, y: 0, z: 0 }); },
    setAuto(on: boolean) { auto = on; rotate?.(on); },
    setActive(on: boolean) { active = on; app?.(on); },
    get listening() { return !!sample; },
    get subscribed() { return !!rotate || !!app; },
  };
}

describe('the ride screen holding the orientation', () => {
  it('locks the way up the screen already is, then turns with the phone', async () => {
    const p = phone();
    startRideRotation(p.io, () => false);
    await p.answer();
    expect(p.log).toEqual(['PORTRAIT_UP']);
    p.hold(1000);
    expect(p.log).toEqual(['PORTRAIT_UP', 'LANDSCAPE_RIGHT']);
  });

  it('asks whether the rider is moving at each sample', async () => {
    const p = phone();
    let moving = true;
    startRideRotation(p.io, () => moving);
    await p.answer();
    p.hold(1500);
    expect(p.log).toEqual(['PORTRAIT_UP']);
    moving = false;
    p.hold(100, 1600);
    expect(p.log).toEqual(['PORTRAIT_UP', 'LANDSCAPE_RIGHT']);
  });

  // The failure: the rider leaves while the phone is still answering, and the late lock holds every other screen sideways or upright.
  it('locks nothing when the screen is left before the phone answers', async () => {
    const p = phone();
    const stop = startRideRotation(p.io, () => false);
    stop();
    await p.answer();
    expect(p.log).toEqual(['unlock']);
    expect(p.listening).toBe(false);
    expect(p.subscribed).toBe(false);
  });

  it('gives the screen back and stops listening when it is left', async () => {
    const p = phone();
    const stop = startRideRotation(p.io, () => false);
    await p.answer();
    stop();
    expect(p.log).toEqual(['PORTRAIT_UP', 'unlock']);
    expect(p.listening).toBe(false);
    expect(p.subscribed).toBe(false);
  });

  it('leaves the screen to Android while auto-rotate is off, and takes over again when it is switched on', async () => {
    const p = phone({ autoRotate: false });
    startRideRotation(p.io, () => false);
    expect(p.log).toEqual(['unlock']);
    expect(p.listening).toBe(false);
    p.setAuto(true);
    await p.answer('LANDSCAPE_LEFT');
    expect(p.log).toEqual(['unlock', 'LANDSCAPE_LEFT']);
    p.setAuto(false);
    expect(p.log).toEqual(['unlock', 'LANDSCAPE_LEFT', 'unlock']);
    expect(p.listening).toBe(false);
  });

  it('locks nothing when auto-rotate goes off before the phone answers', async () => {
    const p = phone();
    startRideRotation(p.io, () => false);
    p.setAuto(false);
    await p.answer();
    expect(p.log).toEqual(['unlock']);
    expect(p.listening).toBe(false);
  });

  it('stops the sensor in the background and reads the screen again on return', async () => {
    const p = phone();
    startRideRotation(p.io, () => false);
    await p.answer();
    p.setActive(false);
    expect(p.listening).toBe(false);
    p.setActive(true);
    await p.answer('LANDSCAPE_LEFT');
    expect(p.log).toEqual(['PORTRAIT_UP', 'LANDSCAPE_LEFT']);
    expect(p.listening).toBe(true);
  });

  it('waits for the app to be on screen before it does anything', async () => {
    const p = phone({ active: false });
    startRideRotation(p.io, () => false);
    expect(p.log).toEqual([]);
    p.setActive(true);
    await p.answer();
    expect(p.log).toEqual(['PORTRAIT_UP']);
  });

  it('a refused lock or an unanswered screen is not an unhandled error', async () => {
    const p = phone();
    const io: RotationPhone = { ...p.io, side: () => Promise.reject(new Error('no activity')), unlock: () => Promise.reject(new Error('no activity')) };
    const stop = startRideRotation(io, () => false);
    await Promise.resolve();
    stop();
    await Promise.resolve();
    expect(p.listening).toBe(false);
  });
});
