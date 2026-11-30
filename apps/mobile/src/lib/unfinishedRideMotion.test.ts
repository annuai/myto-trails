import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ granted: true, released: 0, acquired: 0, shakeStopped: 0, shake: undefined as undefined | ((t: number, vib: number, stepHz: number, peak: number) => void), motion: true, started: 0, stopped: 0, history: [] as unknown[] }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-sensors', () => ({ Pedometer: { getPermissionsAsync: async () => ({ granted: h.motion, status: h.motion ? 'granted' : 'undetermined' }), requestPermissionsAsync: async () => { throw new Error('asked'); } } }));
vi.mock('../../modules/ride-activity', () => ({ RideActivityNative: { isAvailable: () => true, start: () => { h.started++; }, stop: () => { h.stopped++; }, recent: async () => h.history, addListener: () => ({ remove: () => undefined }) } }));
const mk = vi.hoisted(() => async <T extends object>(init: T) => (await import('zustand')).create<T>(() => init));
vi.mock('expo-location', () => ({ getForegroundPermissionsAsync: async () => ({ status: h.granted ? 'granted' : 'denied' }) }));
vi.mock('@/lib/shakeSensor', () => ({ startShakeSensor: (on: NonNullable<typeof h.shake>) => { h.shake = on; return () => { h.shakeStopped++; h.shake = undefined; }; } }));
vi.mock('@/store/recorder', async () => ({ useRecorder: await mk({ status: 'idle', recoverable: null as null | { startedAt: number; points: number } }) }));
vi.mock('@/store/location', async () => ({ useLocation: await mk({ fix: undefined as unknown, acquire: () => { h.acquired++; return () => { h.released++; }; } }) }));
vi.mock('@/store/motion', async () => ({ useMotion: (await import('@/store/motionCore')).createMotionStore() }));

import { useLocation } from '@/store/location';
import { useMotion } from '@/store/motion';
import { useRecorder } from '@/store/recorder';
import { canTypeNow } from './typingGate';
import { watchUnfinishedRide } from '@/lib/unfinishedRideMotion';

const canType = () => canTypeNow({ riding: false, unfinished: useRecorder.getState().recoverable !== null, stopped: useMotion.getState().stopped });
/** Ten seconds of fixes at `mps`, heading north at that speed. */
const feed = async (mps: number) => {
  for (let i = 0; i < 10; i++) {
    useLocation.setState({ fix: { lat: 13 + (i * mps) / 111_320, lng: 77.6, t: Date.now(), speed: mps, accuracy: 5 } });
    await vi.advanceTimersByTimeAsync(1000);
  }
};

describe('motion while an unfinished ride waits', () => {
  let stop: () => void;
  beforeEach(() => { vi.useFakeTimers(); Object.assign(h, { granted: true, released: 0, acquired: 0, shakeStopped: 0, motion: true, started: 0, stopped: 0, history: [] }); useRecorder.setState({ status: 'idle', recoverable: null }); useMotion.getState().reset(); stop = watchUnfinishedRide(); });
  afterEach(() => { stop(); vi.useRealTimers(); });

  it('lets a standing rider type, which nothing could do before', async () => {
    useRecorder.setState({ recoverable: { startedAt: 1, points: 10 } });
    await vi.advanceTimersByTimeAsync(0);
    expect(canType()).toBe(false);
    await feed(0);
    expect(canType()).toBe(true);
  });
  it('keeps typing shut while the phone is really riding', async () => {
    useRecorder.setState({ recoverable: { startedAt: 1, points: 10 } });
    await vi.advanceTimersByTimeAsync(0);
    await feed(12);
    expect(canType()).toBe(false);
  });
  it('lets go of the sensors once the ride is taken up or discarded', async () => {
    useRecorder.setState({ recoverable: { startedAt: 1, points: 10 } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.acquired).toBe(1);
    useRecorder.setState({ status: 'running', recoverable: null });
    expect(h.released).toBe(1);
    expect(h.shakeStopped).toBe(1);
    expect(useMotion.getState().activity).toBe('unknown');
  });
  it('reads the phone’s activity only where the rider has allowed it', async () => {
    h.motion = false;
    useRecorder.setState({ recoverable: { startedAt: 1, points: 10 } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.started).toBe(0);
    useRecorder.setState({ recoverable: null });
    h.motion = true;
    useRecorder.setState({ recoverable: { startedAt: 1, points: 10 } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.started).toBe(1);
    useRecorder.setState({ recoverable: null });
    expect(h.stopped).toBe(1);
  });
  it.each([[40_000, true], [5_000, false]])('with the phone still for %s ms by its history, the first fix with no speed reading unlocks = %s', async (ago, unlocks) => {
    h.history = [{ t: Date.now() - 300_000, confidence: 2, automotive: true }, { t: Date.now() - ago, confidence: 2, stationary: true }, { t: Date.now() - 1000, confidence: 2, stationary: true }];
    useRecorder.setState({ recoverable: { startedAt: 1, points: 10 } });
    await vi.advanceTimersByTimeAsync(0);
    useLocation.setState({ fix: { lat: 13, lng: 77.6, t: Date.now(), speed: -1, accuracy: 8 } });
    expect(canType()).toBe(unlocks);
  });
  it('does not watch with no unfinished ride, and never asks for location access', async () => {
    await vi.advanceTimersByTimeAsync(0);
    expect(h.acquired).toBe(0);
    h.granted = false;
    useRecorder.setState({ recoverable: { startedAt: 1, points: 10 } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.acquired).toBe(0);
  });
});

describe('RecorderHost wiring', () => {
  const host = readFileSync(resolve(__dirname, '../RecorderHost.tsx'), 'utf8');
  it('starts the watch', () => expect(host).toContain('useEffect(() => watchUnfinishedRide(), [])'));
  it('keeps what the detector knows across a pause, so a pause pressed while moving does not open typing', () => {
    expect(host.match(/useMotion\.getState\(\)\.reset\(\)/g)).toHaveLength(1);
    expect(host).toMatch(/useMotion\.getState\(\)\.reset\(\);\n\s*\}, \[status, source\]\);/);
  });
});
