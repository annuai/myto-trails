import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const file = (path: string) => readFileSync(join(root, path), 'utf8');
const screen = (path: string) => file(join('app', path));
const sources = ['app', 'src'].flatMap((dir) => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).filter((p) => /(?<!\.test)\.tsx?$/.test(p)).map((p) => join(dir, p)));

// Bug: turning the phone showed the old layout stretched across the screen while the app rebuilt the new one (see `ui/Columns`).
describe('screens when the phone turns', () => {
  it('live ride draws one map for both ways up, so turning on the handlebar mount does not rebuild it', () => {
    expect(screen('ride/live.tsx').match(/<OsmMap\b/g)).toHaveLength(1);
  });
  it('the trail page does not swap between two trees', () => {
    expect(screen('trail/[id].tsx')).not.toMatch(/landscape \? <Columns/);
  });
  it('the trail list lets the native layout fit its cards, with no width picked by orientation', () => {
    expect(screen('(tabs)/trails.tsx')).not.toMatch(/width: landscape/);
  });
});

// Bug: a bump or a pothole turned the live ride screen, so the app holds its orientation there (see `lib/rideOrientation`).
describe('the live ride screen\'s own rotation', () => {
  it('is used by the live ride screen', () => {
    expect(screen('ride/live.tsx')).toContain('useRideRotation(');
  });
  it('is Android only, and gives the screen back when it is left', () => {
    expect(file('src/features/ride/useRideRotation.ts')).toContain("Platform.OS === 'android'");
    expect(file('src/features/ride/useRideRotation.ts')).toContain('unlockAsync');
    expect(file('src/features/ride/rideRotationSession.ts')).toMatch(/return \(\) => \{[^}]*phone\.unlock\(\)/);
  });
  // Another rate for any one listener changes it for all, and crash detection judges windows of samples taken at this one.
  it('every setting of the accelerometer\'s rate uses the one shared rate', () => {
    const rates = sources.flatMap((p) => [...file(p).matchAll(/Accelerometer\.setUpdateInterval\(([^)]*)\)/g)].map((m) => m[1]));
    expect(rates.length).toBeGreaterThan(0);
    expect(new Set(rates)).toEqual(new Set(['ACCEL_RATE_MS']));
  });
});
