import { describe, expect, it } from 'vitest';
import type { HandoffItem } from '@/api/handoff';
import { vi } from 'vitest';
import { applyHandoff, latestHandoff, pollDelayMs, sentWords } from './handoff';

const item = (id: string, createdAt: string): HandoffItem => ({ id, kind: 'destination', lat: 1, lng: 2, name: id, fromLabel: 'iPhone', createdAt });

describe('latestHandoff', () => {
  it('picks the newest of several', () => { expect(latestHandoff([item('a', '2026-12-06T10:00:00Z'), item('b', '2026-12-06T10:05:00Z'), item('c', '2026-12-06T09:00:00Z')])?.id).toBe('b'); });
  it('is nothing when none are waiting', () => { expect(latestHandoff([])).toBeUndefined(); });
});

describe('sentWords', () => {
  it('says what to do when no other phone is known', () => { expect(sentWords(0)).toMatch(/Open Myto on your other phone/); });
  it('counts the phones', () => { expect(sentWords(1)).toMatch(/other phone/); expect(sentWords(3)).toBe('Sent to 3 phones. It opens on each.'); });
});

describe('applyHandoff', () => {
  const it1 = item('Nandi Hills', '2026-12-06T10:00:00Z');
  it('opens the ride page on the place when not recording', () => {
    const ask = vi.fn(); const openRide = vi.fn();
    applyHandoff(it1, { recording: false, ask, openRide });
    expect(openRide).toHaveBeenCalledWith({ lat: 1, lng: 2, name: 'Nandi Hills' });
    expect(ask).not.toHaveBeenCalled();
  });
  it('only asks, and never re-plans, while a ride is being recorded', () => {
    const ask = vi.fn(); const openRide = vi.fn();
    applyHandoff(it1, { recording: true, ask, openRide });
    expect(ask).toHaveBeenCalledWith({ lat: 1, lng: 2 }, 'Nandi Hills');
    expect(openRide).not.toHaveBeenCalled();
  });
});

describe('pollDelayMs', () => {
  it('asks often at first, then settles, so a phone left open does not keep the radio busy', () => {
    expect(pollDelayMs(0)).toBe(20_000);
    expect(pollDelayMs(5)).toBe(20_000);
    expect(pollDelayMs(6)).toBe(60_000);
    expect(pollDelayMs(18)).toBe(120_000);
    expect(pollDelayMs(500)).toBe(120_000);
  });
});
