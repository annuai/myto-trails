import { describe, expect, it } from 'vitest';
import { dark, fixed, type Palette } from './tokens';
import { themes } from './themes';

/** WCAG 2.2 relative luminance and contrast ratio of two `#rrggbb` colours. */
const channel = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => { const n = parseInt(hex.slice(1, 7), 16); return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255); };
const ratio = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };

const TEXT = 4.5; // normal text
const UI = 3; // component boundaries, icons, state indicators
const INK = 7; // text on the ink fill: held to a higher bar so the glow can never weaken it

// Every theme in both modes is held to the same bars: a new theme cannot ship with a colour that fails one.
const palettes: [string, Palette][] = themes.flatMap((t) => [[`${t.id} light`, t.palettes.light], [`${t.id} dark`, t.palettes.dark]] as [string, Palette][]);
const words = ['ink', 'muted', 'accent', 'good', 'caution', 'stop', 'unknown'] as const;
const surfaces = ['paper', 'card', 'raised', 'field', 'accentSubtle', 'bar'] as const;

describe.each(palettes)('contrast, %s', (_name, p) => {
  it.each(words.flatMap((w) => surfaces.map((s) => [w, s] as const)))('%s text on %s is at least 4.5:1', (w, s) => {
    expect(ratio(p[w], p[s])).toBeGreaterThanOrEqual(TEXT);
  });

  it('text tones on every stop of the page gradient are at least 4.5:1', () => {
    for (const stop of p.gradient) for (const w of words) expect(ratio(p[w], stop), `${w} on ${stop}`).toBeGreaterThanOrEqual(TEXT);
  });

  it('onInk is at least 7:1 on every stop of the ink fill', () => {
    for (const stop of p.inkFill.colors) expect(ratio(p.onInk, stop), `onInk on ${stop}`).toBeGreaterThanOrEqual(INK);
  });

  it('every stop of the ink fill stands apart from the page, a card and the raised surface (3:1)', () => {
    for (const stop of p.inkFill.colors) for (const s of ['paper', 'card', 'raised'] as const) expect(ratio(stop, p[s]), `${stop} on ${s}`).toBeGreaterThanOrEqual(UI);
  });

  it('accentInk on the accent and on every stop of the accent fill is at least 4.5:1', () => {
    expect(ratio(p.accentInk, p.accent)).toBeGreaterThanOrEqual(TEXT);
    for (const stop of p.accentFill.colors) expect(ratio(p.accentInk, stop), `accentInk on ${stop}`).toBeGreaterThanOrEqual(TEXT);
  });

  it('text tones on every stop of every hero sky are at least 4.5:1', () => {
    for (const [when, stops] of Object.entries(p.sky)) for (const stop of stops) for (const w of words) expect(ratio(p[w], stop), `${w} on ${when} ${stop}`).toBeGreaterThanOrEqual(TEXT);
  });

  it('ink and tintMuted on every stop of every action card tint are at least 4.5:1', () => {
    for (const [k, f] of Object.entries(p.tintFill)) for (const stop of f.colors) for (const w of ['ink', 'tintMuted'] as const) expect(ratio(p[w], stop), `${w} on ${k} ${stop}`).toBeGreaterThanOrEqual(TEXT);
  });

  it('the live ride controls and the cards over its map: ink 7:1 on every control stop, every text tone 4.5:1 on every card stop', () => {
    for (const stop of p.controlFill.colors) expect(ratio(p.ink, stop), `ink on control ${stop}`).toBeGreaterThanOrEqual(INK);
    for (const stop of p.hudFill.colors) for (const w of words) expect(ratio(p[w], stop), `${w} on hud ${stop}`).toBeGreaterThanOrEqual(TEXT);
  });

  it('the white arrow on every stop of the Record fill is at least 3:1', () => {
    for (const stop of p.recordFill.colors) expect(ratio(fixed.white, stop), `white on ${stop}`).toBeGreaterThanOrEqual(UI);
  });

  it('text on the always-dark surface (nightFill): ink 7:1, the rest 4.5:1, judged with the matching dark palette', () => {
    const night = themes.find((t) => t.palettes.light === p || t.palettes.dark === p)!.palettes.dark;
    for (const stop of p.nightFill.colors) {
      expect(ratio(night.ink, stop), `ink on ${stop}`).toBeGreaterThanOrEqual(INK);
      for (const w of ['muted', 'accent', 'caution', 'stop'] as const) expect(ratio(night[w], stop), `${w} on ${stop}`).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('tab bar labels: selected ink, unselected tabLabel (7:1 on the bar, 4.5:1 on the selected pill)', () => {
    expect(ratio(p.ink, p.bar)).toBeGreaterThanOrEqual(TEXT);
    expect(ratio(p.ink, p.paper)).toBeGreaterThanOrEqual(TEXT);
    expect(ratio(p.tabLabel, p.bar)).toBeGreaterThanOrEqual(INK);
    expect(ratio(p.tabLabel, p.paper)).toBeGreaterThanOrEqual(TEXT);
  });

  it('the resting outline of a text box, and an unticked checkbox, are at least 3:1 on paper, card and field', () => {
    for (const s of ['paper', 'card', 'field'] as const) {
      expect(ratio(p.edge, p[s]), `edge on ${s}`).toBeGreaterThanOrEqual(UI);
      expect(ratio(p.muted, p[s]), `muted on ${s}`).toBeGreaterThanOrEqual(UI);
    }
  });

  it('ink and tabLabel read on every Dash action card colour (4.5:1), and the card stands apart from the page (1.1:1)', () => {
    for (const [k, bg] of Object.entries(p.cardTint)) {
      expect(ratio(p.ink, bg), `ink on ${k}`).toBeGreaterThanOrEqual(TEXT);
      expect(ratio(p.tabLabel, bg), `tabLabel on ${k}`).toBeGreaterThanOrEqual(TEXT);
      expect(ratio(bg, p.paper), `${k} on paper`).toBeGreaterThanOrEqual(1.1);
    }
  });

  it('rider colours read as text on paper and raised', () => {
    for (const r of p.riders) for (const s of ['paper', 'raised'] as const) expect(ratio(r, p[s]), `${r} on ${s}`).toBeGreaterThanOrEqual(TEXT);
  });
});

describe('surfaces that are dark in both themes (ride bar, action banner, share cards)', () => {
  it('dark-palette text on every stop of the always-dark fill: ink and white 7:1, the rest 4.5:1', () => {
    for (const stop of fixed.inkFill.colors) {
      expect(ratio(dark.ink, stop), `ink on ${stop}`).toBeGreaterThanOrEqual(INK);
      expect(ratio(fixed.white, stop), `white on ${stop}`).toBeGreaterThanOrEqual(INK);
      for (const w of ['muted', 'accent', 'caution', 'stop'] as const) expect(ratio(dark[w], stop), `${w} on ${stop}`).toBeGreaterThanOrEqual(TEXT);
    }
  });
  it('white labels on the record and stop fills are at least 4.5:1', () => {
    for (const t of themes) expect(ratio(fixed.white, t.palettes.light.record)).toBeGreaterThanOrEqual(TEXT);
    expect(ratio(fixed.white, fixed.stopFill)).toBeGreaterThanOrEqual(TEXT);
  });
  it('the banner icon chip (caution on raised) is at least 3:1', () => {
    for (const t of themes) expect(ratio(t.palettes.dark.caution, t.palettes.dark.raised)).toBeGreaterThanOrEqual(UI);
  });
});
