import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { size, space } from '@/theme/tokens';
import { canTilt, compassTop, followMoveMs, followView, MAX_FOLLOW_ZOOM, safeMove, TILT_DEG, TILT_LEAD } from './cameraMove';

describe('safeMove', () => {
  it('runs the move', () => {
    const move = vi.fn(() => Promise.resolve());
    safeMove(move);
    expect(move).toHaveBeenCalledOnce();
  });

  // Sentry MYTO-MOBILE-3/5: the map's camera commands are async native calls, and one sent just as the map closes rejects with "Invalid reactTag ... could not find MLRNCamera".
  it('swallows a move the phone rejects, which would otherwise be an unhandled rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    safeMove(() => Promise.reject(new Error('Invalid `reactTag` 878, could not find MLRNCamera')));
    await new Promise((r) => setTimeout(r, 10));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('swallows a move that throws at once because the map is not drawn yet', () => {
    expect(() => safeMove(() => { throw new Error('NativeCameraComponent ref is null'); })).not.toThrow();
  });
});

describe('followView', () => {
  const at = { zoom: 15, covered: { top: 100, bottom: 60, left: 0 }, height: 760, tilted: false };
  it('looks straight down, at the rider\'s own zoom, in the middle of the clear part', () => {
    expect(followView(at)).toEqual({ pitch: 0, zoom: 15, padding: { top: 100, right: 0, bottom: 60, left: 0 } });
  });
  it('tilts, comes closer and sets the rider low in the clear part while navigating', () => {
    expect(followView({ ...at, tilted: true })).toEqual({ pitch: TILT_DEG, zoom: 16, padding: { top: 100 + 600 * TILT_LEAD, right: 0, bottom: 60, left: 0 } });
  });
  it('never zooms past the closest the map follows at', () => {
    expect(followView({ ...at, zoom: MAX_FOLLOW_ZOOM, tilted: true }).zoom).toBe(MAX_FOLLOW_ZOOM);
  });
  // Bug: after the phone turned, Android kept the padding of the other way up, because "nothing covered" was sent as no padding at all.
  it('states the padding even when nothing covers the map', () => {
    expect(followView({ zoom: 15, height: 400, tilted: false }).padding).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });
});

describe('canTilt', () => {
  // Bug: riding with no destination never offered the 3D view, because the tilt waited for the screen to be guiding somewhere.
  it('tilts the live map that follows the rider, with or without a destination', () => {
    expect(canTilt({ follow: true, pointer: true })).toBe(true);
  });
  it('stays flat on a small map that follows without a pointer, and on a map that does not follow', () => {
    expect(canTilt({ follow: true })).toBe(false);
    expect(canTilt({ pointer: true })).toBe(false);
  });
  it.each(['OsmMap.tsx', 'OsmMap.web.tsx', 'types.ts', '../../../app/ride/live.tsx'])('%s does not ask whether the screen is navigating', (file) => {
    expect(readFileSync(join(__dirname, file), 'utf8')).not.toMatch(/\bnavigating\b[?=,}!&]/);
  });
});

describe('compassTop', () => {
  it('sits under the map\'s own enlarge button when the screen covers nothing there', () => {
    expect(compassTop()).toBe(size.compact + space[4]);
  });
  // Bug: the live ride's two round buttons in the top right corner lay over the map's compass.
  it('sits below whatever the screen floats over the top right corner', () => {
    const buttons = space[3] + 2 * size.compact + space[2];
    expect(compassTop(buttons)).toBeGreaterThan(buttons);
  });
  it('is told by the live ride how tall its buttons are', () => {
    expect(readFileSync(join(__dirname, '../../../app/ride/live.tsx'), 'utf8')).toMatch(/topRight:/);
  });
});

describe('followMoveMs', () => {
  it('switches between 2D and 3D at once, not as a glide', () => {
    expect(followMoveMs({ sizeChanged: false, pitchChanged: true, zoomChanged: true, glideMs: 1000 })).toBe(0);
  });
  it('lands a new map size at once, eases a zoom and glides between fixes', () => {
    expect(followMoveMs({ sizeChanged: true, pitchChanged: false, zoomChanged: false, glideMs: 1000 })).toBe(0);
    expect(followMoveMs({ sizeChanged: false, pitchChanged: false, zoomChanged: true, glideMs: 1000 })).toBe(120);
    expect(followMoveMs({ sizeChanged: false, pitchChanged: false, zoomChanged: false, glideMs: 1000 })).toBe(1000);
    expect(followMoveMs({ sizeChanged: false, pitchChanged: false, zoomChanged: false })).toBe(900);
  });
  // On iPhone the tilted view also changes the map's inset, and that change can cancel a camera move in flight; standing still, no new fix
  // came to repair it, so the switch sometimes did nothing. The tilt is set again once the inset has landed.
  it('sets the tilt again on the next frame, after the map has taken its new inset', () => {
    expect(readFileSync(join(__dirname, 'OsmMap.tsx'), 'utf8')).toMatch(/requestAnimationFrame\(\(\) => safeMove\(tilt\)\)/);
  });
});
