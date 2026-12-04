import { describe, expect, it } from 'vitest';
import { contourPaths } from './contourPaths';

describe('contourPaths', () => {
  it('draws the same lines for the same seed, and different lines for another', () => {
    const a = contourPaths({ width: 300, height: 200, seed: 7 });
    expect(contourPaths({ width: 300, height: 200, seed: 7 })).toEqual(a);
    expect(contourPaths({ width: 300, height: 200, seed: 8 })).not.toEqual(a);
  });
  it('gives each peak its rings as closed paths, every fourth an index contour', () => {
    const paths = contourPaths({ width: 300, height: 200, rings: 6 });
    expect(paths).toHaveLength(6 + 3);
    for (const { d } of paths) { expect(d.startsWith('M')).toBe(true); expect(d.endsWith('Z')).toBe(true); }
    expect(paths.map((p) => p.index)).toEqual([true, false, false, false, true, false, false, false, true]);
  });
  it('draws nothing in a box that has not been measured yet', () => {
    expect(contourPaths({ width: 0, height: 200 })).toEqual([]);
  });
});
