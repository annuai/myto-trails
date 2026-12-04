import { describe, expect, it } from 'vitest';
import { contour, defaultTheme, extendTheme, skyAt, survey, themeById, themes } from './themes';
import { dark, light, radius, type } from './tokens';

describe('themes', () => {
  it('Survey keeps the look from before themes: the palettes, type and shapes it always had, and no extras', () => {
    expect(survey.palettes).toEqual({ light, dark });
    expect(survey.type).toBe(type);
    expect(survey.recipes.button).toEqual({ radius: radius.control, sheen: false, lift: null, haptic: false });
    expect(survey.motion).toEqual({ pressDepth: 1, pressBounce: 0, enterDistance: 1, springy: false, stagger: false });
    expect(survey.recipes.card).toEqual({ rim: false, lift: null, well: false });
    expect(survey.recipes.hero).toEqual({ sky: false });
    expect(survey.recipes.page.contour).toBe(false);
    for (const p of [light, dark]) { expect(p.sky.day).toEqual([p.card]); for (const f of Object.values(p.tintFill)) expect(f.colors).toHaveLength(1); }
  });

  it('Contour is the default, and an unknown or removed theme falls back to it, so a stored choice can never break the app', () => {
    expect(defaultTheme).toBe(contour);
    expect(themeById('survey')).toBe(survey);
    expect(themeById('gone')).toBe(contour);
    expect(themeById(undefined)).toBe(contour);
  });

  it('ids are unique (they are stored on the phone)', () => {
    expect(new Set(themes.map((t) => t.id)).size).toBe(themes.length);
  });

  it('extendTheme changes only what it is given and leaves the base alone', () => {
    const t = extendTheme(survey, { id: 'x', name: 'X', blurb: '', recipes: { card: { rim: true } } });
    expect(t.recipes.card).toEqual({ rim: true, lift: null, well: false });
    expect(t.recipes.button).toEqual(survey.recipes.button);
    expect(survey.recipes.card.rim).toBe(false);
  });

  it('Contour keeps the reading sizes: only display text grows', () => {
    for (const v of ['body', 'bodyMedium', 'label', 'labelMedium', 'caption', 'data', 'live'] as const) expect(contour.type[v]).toEqual(type[v]);
  });

  it.each([[5, 'dawn'], [8, 'dawn'], [9, 'day'], [16, 'day'], [17, 'dusk'], [19, 'dusk'], [20, 'night'], [0, 'night'], [4, 'night']] as const)('the sky at %i is %s', (h, sky) => {
    expect(skyAt(h)).toBe(sky);
  });
});
