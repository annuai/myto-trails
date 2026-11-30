import { describe, expect, it } from 'vitest';
import { marquee } from '@/ui/Marquee.tokens';
import { marqueePlan } from './marquee';

describe('marqueePlan', () => {
  const at = { textW: 400, boxW: 300, reduced: false };
  it('stays still when the line fits, or before it is measured', () => {
    expect(marqueePlan({ ...at, textW: 300 }).scroll).toBe(false);
    expect(marqueePlan({ ...at, boxW: 0 }).scroll).toBe(false);
    expect(marqueePlan({ ...at, textW: 0 }).scroll).toBe(false);
  });
  it('stays still when the rider asked for less motion', () => expect(marqueePlan({ ...at, reduced: true }).scroll).toBe(false));
  it('moves one copy and the gap along, at a steady speed', () => {
    const p = marqueePlan(at);
    expect(p.scroll).toBe(true);
    expect(p.distance).toBe(p.slotW + marquee.gap);
    expect(p.slotW).toBeGreaterThanOrEqual(at.textW);
    expect(p.durationMs).toBeCloseTo((p.distance / marquee.speed) * 1000);
  });
  // The distance to go changes every few seconds: a plan that moved with each digit would send the line back to its start each time.
  it('keeps the same plan while the text changes width only a little', () => {
    expect(marqueePlan({ ...at, textW: 397.2 })).toEqual(marqueePlan({ ...at, textW: 402.9 }));
  });
});
