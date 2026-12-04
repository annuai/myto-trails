import { describe, expect, it } from 'vitest';
import { splitAlpha, withAlpha } from './color';

describe('withAlpha', () => {
  it('writes a six digit colour with the opacity', () => {
    expect(withAlpha('#e7ebee', 0)).toBe('rgba(231, 235, 238, 0)');
    expect(withAlpha('#ffffff', 0.5)).toBe('rgba(255, 255, 255, 0.5)');
  });
  it('writes a three digit colour', () => {
    expect(withAlpha('#f80', 1)).toBe('rgba(255, 136, 0, 1)');
  });
});

describe('splitAlpha', () => {
  it('splits the alpha out of a line colour, so a gradient stop on the phone keeps the lines faint', () => {
    expect(splitAlpha('rgba(110,58,48,0.10)')).toEqual({ color: 'rgb(110,58,48)', alpha: 0.1 });
    expect(splitAlpha('rgba(0, 0, 0, 0)')).toEqual({ color: 'rgb(0,0,0)', alpha: 0 });
    expect(splitAlpha('#6e3a30')).toEqual({ color: '#6e3a30', alpha: 1 });
  });
});
