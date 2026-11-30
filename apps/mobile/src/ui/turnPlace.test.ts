import { describe, expect, it } from 'vitest';
import { turnCover } from './turnPlace';

/** The size the native layout gives the cover's strip inside a screen of `w` by `h`: pinned at both ends, never below nothing. */
const size = (strip: ReturnType<typeof turnCover>['strip'], w: number, h: number) => ({
  w: Math.max(0, w - (strip.left ?? 0) - (strip.right ?? 0)),
  h: Math.max(0, h - (strip.top ?? 0) - (strip.bottom ?? 0)),
});
const shows = (drawnFor: [number, number], screen: [number, number]) => {
  const s = size(turnCover(...drawnFor).strip, ...screen);
  return s.w > 0 && s.h > 0;
};

// Bug: the ride screen kept the old orientation's buttons on the turned screen until the app had redrawn. The cover must therefore be
// shown and hidden by the native layout alone: the redraw it waits for cannot be what shows it.
describe('turnCover', () => {
  const upright: [number, number] = [461, 1024], sideways: [number, number] = [1024, 461];

  it.each([['upright', upright], ['sideways', sideways]])('is nothing while the screen is the way it was drawn (%s)', (_, s) => {
    expect(shows(s, s)).toBe(false);
  });
  it('appears when the screen turns under a drawing made for the other way up', () => {
    expect(shows(upright, sideways)).toBe(true);
    expect(shows(sideways, upright)).toBe(true);
  });
  // A hidden status bar or a keyboard changes the height a little; that is not a turn.
  it('stays away when the screen only loses or gains a bar', () => {
    expect(shows(upright, [461, 1070])).toBe(false);
    expect(shows(sideways, [1024, 510])).toBe(false);
  });
  it('puts the spinner in the middle of the turned screen', () => {
    expect(turnCover(...upright).spinner).toMatchObject({ right: 1024 / 2, bottom: 461 / 2 });
    expect(turnCover(...sideways).spinner).toMatchObject({ left: 461 / 2, bottom: 1024 / 2 });
  });
});
