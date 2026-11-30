import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  os: 'ios', present: true, available: true, perm: { granted: true, status: 'granted' }, requests: 0, starts: 0, stops: 0, queries: 0,
  history: [] as unknown[], emit: undefined as undefined | ((n: unknown) => void),
}));
vi.mock('react-native', () => ({ Platform: { get OS() { return h.os; } } }));
vi.mock('expo-sensors', () => ({ Pedometer: { getPermissionsAsync: async () => h.perm, requestPermissionsAsync: async () => { h.requests++; return h.perm; } } }));
vi.mock('../../modules/ride-activity', () => ({
  get RideActivityNative() {
    return h.present ? {
      isAvailable: () => h.available, start: () => { h.starts++; }, stop: () => { h.stops++; },
      recent: async () => { h.queries++; return h.history; },
      addListener: (_: string, on: (n: unknown) => void) => { h.emit = on; return { remove: () => { h.emit = undefined; } }; },
    } : null;
  },
}));

import { activityPermission, recentActivity, requestActivityPermission, startActivity, toReading } from './osActivity';
import type { OsReading } from './motionFusion';

beforeEach(() => { vi.useFakeTimers(); Object.assign(h, { os: 'ios', present: true, available: true, perm: { granted: true, status: 'granted' }, requests: 0, starts: 0, stops: 0, queries: 0, history: [], emit: undefined }); });
afterEach(() => { vi.useRealTimers(); });
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('toReading', () => {
  const ios = (flags: object, confidence = 2) => toReading({ t: 5, confidence, ...flags });
  it('reads a vehicle standing still on iOS as stationary, in a vehicle', () => {
    expect(ios({ stationary: true, automotive: true })).toEqual({ t: 5, activity: 'stationary', conf: 1, inVehicle: true });
  });
  it('maps the iOS flags and its three confidences', () => {
    expect([ios({ automotive: true }), ios({ cycling: true }), ios({ walking: true }), ios({ running: true }), ios({ stationary: true }), ios({})].map((r) => r.activity))
      .toEqual(['automotive', 'cycling', 'walking', 'walking', 'stationary', 'unknown']);
    expect([0, 1, 2].map((c) => ios({ walking: true }, c).conf)).toEqual([0.33, 0.66, 1]);
  });
  it('maps the Android names and its percentage', () => {
    const names = ['IN_VEHICLE', 'ON_BICYCLE', 'ON_FOOT', 'WALKING', 'RUNNING', 'STILL', 'TILTING', 'UNKNOWN'];
    expect(names.map((type) => toReading({ t: 1, type, confidence: 75 }).activity)).toEqual(['automotive', 'cycling', 'walking', 'walking', 'walking', 'stationary', 'unknown', 'unknown']);
    expect(toReading({ t: 1, type: 'STILL', confidence: 75 })).toEqual({ t: 1, activity: 'stationary', conf: 0.75 });
  });
});

describe('without the module, the permission or a phone', () => {
  it.each([
    ['no native module', () => { h.present = false; }],
    ['no Play services or coprocessor', () => { h.available = false; }],
    ['the web', () => { h.os = 'web'; }],
    ['permission not asked yet', () => { h.perm = { granted: false, status: 'undetermined' }; }],
    ['permission denied', () => { h.perm = { granted: false, status: 'denied' }; }],
  ])('starts nothing and never asks: %s', async (_, set) => {
    set();
    const stop = startActivity(() => undefined);
    await settle();
    expect(await recentActivity(60_000)).toEqual([]);
    stop();
    expect([h.starts, h.stops, h.queries, h.requests]).toEqual([0, 0, 0, 0]);
  });
  it('says unsupported, and does not ask even when told to', async () => {
    h.present = false;
    expect(await activityPermission()).toBe('unsupported');
    expect(await requestActivityPermission()).toBe('unsupported');
    expect(h.requests).toBe(0);
  });
});

describe('startActivity', () => {
  it('repeats the last reading every 5 s, for 90 s after the phone last spoke', async () => {
    const got: OsReading[] = [];
    const stop = startActivity((r) => got.push(r));
    await settle();
    expect(h.starts).toBe(1);
    const at = Date.now();
    h.emit!({ t: 1, confidence: 2, stationary: true });
    await vi.advanceTimersByTimeAsync(200_000);
    expect(got).toHaveLength(19);
    expect(got[0]!.t).toBe(at);
    expect(got[got.length - 1]!.t).toBe(at + 90_000);
    stop();
    expect(h.stops).toBe(1);
  });
  it('stopped before the permission answer comes back, it never starts', async () => {
    startActivity(() => undefined)();
    await settle();
    expect(h.starts).toBe(0);
  });
  it('keeps the phone reporting while another watcher remains', async () => {
    const a = startActivity(() => undefined), b = startActivity(() => undefined);
    await settle();
    a();
    expect(h.stops).toBe(0);
    b();
    expect(h.stops).toBe(1);
  });
});

describe('recentActivity', () => {
  it('gives the history on iOS, each at the time it began', async () => {
    h.history = [{ t: 100, confidence: 1, stationary: true }];
    expect(await recentActivity(60_000)).toEqual([{ t: 100, activity: 'stationary', conf: 0.66 }]);
  });
  it('is empty on Android', async () => {
    h.os = 'android';
    expect(await recentActivity(60_000)).toEqual([]);
    expect(h.queries).toBe(0);
  });
});

// A second place that asks would raise the system prompt with no explanation, in the middle of starting or opening a ride.
describe('who may raise the motion prompt', () => {
  const root = resolve(__dirname, '../..');
  const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) && !/\.test\./.test(f.name) ? [join(root, dir, f.name)] : []));
  const sources = [...files('src'), ...files('app')];
  const naming = (re: RegExp) => sources.filter((f) => re.test(readFileSync(f, 'utf8'))).map((f) => relative(root, f)).sort();
  it('only lib/osActivity requests the step counter', () => expect(naming(/Pedometer\.requestPermissionsAsync/)).toEqual(['src/lib/osActivity.ts']));
  it('only the Ride screen calls it', () => expect(naming(/requestActivityPermission/)).toEqual(['app/ride/index.tsx', 'src/lib/osActivity.ts']));
});
