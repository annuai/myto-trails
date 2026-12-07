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

// Under inverted colours the story turned light but its map stayed dark under the light veil: the card passed its already turned-over mode to a
// map that turns it over again (2026-12-07).
describe('the ride story map under inverted colours', () => {
  it('turns the card mode over once before asking the map for it', () => {
    const src = readFileSync(join(__dirname, 'RideHero.tsx'), 'utf8');
    expect(src).toContain("useMapDark(mode === 'dark')");
    expect(src).not.toContain("dark={mode === 'dark'}");
  });
});
