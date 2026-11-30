import { beforeEach, describe, expect, it, vi } from 'vitest';

// Just enough of React to call the hook: state and refs are kept between calls, effects run as they are declared.
const r = vi.hoisted(() => {
  const slots: unknown[] = [];
  let i = 0;
  const slot = <T,>(init: () => T): [T, number] => { const n = i++; if (n >= slots.length) slots.push(init()); return [slots[n] as T, n]; };
  return {
    render: <T,>(f: () => T): T => { i = 0; return f(); },
    reset: () => { slots.length = 0; },
    useState: <T,>(v?: T) => { const [x, n] = slot(() => v); return [x, (next: unknown) => { slots[n] = typeof next === 'function' ? (next as (p: unknown) => unknown)(slots[n]) : next; }]; },
    useRef: <T,>(v?: T) => slot(() => ({ current: v }))[0],
    useEffect: (f: () => unknown) => { f(); },
  };
});
vi.mock('react', () => ({ useState: r.useState, useRef: r.useRef, useEffect: r.useEffect }));
const fetchDirections = vi.hoisted(() => vi.fn());
vi.mock('@/lib/turnByTurn', () => ({ fetchDirections, navigateStep: () => ({ arrived: false }) }));
vi.mock('@/store/routePrefs', () => ({ routePrefs: () => undefined }));

import { useDirections } from './useDirections';

const here = { lat: 13, lng: 77.6 }, to = { lat: 13.1, lng: 77.6 }, via = [{ lat: 13.05, lng: 77.6 }];
const kept = { line: [here, to], steps: [], totalM: 1, etaMin: 1 };
const settle = () => new Promise((res) => setTimeout(res, 0));

describe('useDirections', () => {
  beforeEach(() => { r.reset(); fetchDirections.mockReset(); });

  it('asks for the road through the pass-through places', () => {
    fetchDirections.mockResolvedValue(kept);
    r.render(() => useDirections(here, to, { via }));
    expect(fetchDirections.mock.calls[0]![2]).toMatchObject({ via });
  });

  it('takes the kept road when the road service cannot be reached', async () => {
    fetchDirections.mockRejectedValue(new Error('offline'));
    const fallback = vi.fn(() => kept);
    const draw = () => r.render(() => useDirections(here, to, { fallback }));
    draw();
    await settle();
    expect(fallback).toHaveBeenCalledWith(to, here);
    expect(draw()).toMatchObject({ directions: kept, failed: true });
  });
});
