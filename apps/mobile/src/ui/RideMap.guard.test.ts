import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The replay's line is redrawn every frame, but its head was drawn by the rider pointer, which glides 900 ms to each new spot (made for GPS
// fixes a second apart). Fed a new spot every frame it trailed the line by most of a second and vanished short of the end (2026-12-04).
describe('the ride replay head', () => {
  it('asks the map for no glide, so the head is where the line ends', () => {
    expect(readFileSync(join(__dirname, 'RideMap.tsx'), 'utf8')).toMatch(/<OsmMap[\s\S]*glideMs=\{0\}/);
  });
  it('is put in place at once when no glide is asked for', () => {
    expect(readFileSync(join(__dirname, '../lib/useGlidingPuck.ts'), 'utf8')).toMatch(/ms <= 0/);
  });
});
