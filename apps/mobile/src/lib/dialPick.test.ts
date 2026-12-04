import { describe, expect, it } from 'vitest';
import { pointedAt } from './dialPick';

const fan = [-150, -90, -30];

describe('pointedAt', () => {
  it('picks nothing while the finger is still near where it pressed', () => expect(pointedAt(5, -5, fan, 36)).toBeUndefined());
  it('picks the option in the direction of the drag', () => {
    expect(pointedAt(0, -80, fan, 36)).toBe(1);
    expect(pointedAt(-80, -40, fan, 36)).toBe(0);
    expect(pointedAt(80, -40, fan, 36)).toBe(2);
  });
  it('a drag downwards still picks the nearest option, so a release is never ambiguous', () => expect(pointedAt(80, 10, fan, 36)).toBe(2));
});
