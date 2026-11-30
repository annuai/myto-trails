import { describe, expect, it } from 'vitest';
import { cardWords, placeRows, showPlacesButton } from './legCard';
import type { LegPrompt } from './legs';

describe('cardWords', () => {
  it('shows nothing while waiting to ride off, or with nothing to ask', () => {
    expect(cardWords({ kind: 'idle' }, 'Coorg', 0)).toBeNull();
    expect(cardWords({ kind: 'waiting', stopId: 'a' }, 'Coorg', 0)).toBeNull();
  });
  // Nothing may need a tap while moving, so every counting question says what happens by itself, and when.
  it('counts down aloud on the card to what happens by itself', () => {
    expect(cardWords({ kind: 'offTo', stopId: 'a', deadline: 8_000, choosing: false }, 'Coorg', 1_000)).toMatchObject({ title: 'Off to Coorg?', note: 'Starts in 7 s' });
    expect(cardWords({ kind: 'showLine', stopId: 'a', nextId: null, deadline: 3_000 }, 'Loop', 0)).toMatchObject({ title: 'Show the route on the map?', note: 'Loop · shows in 3 s' });
    expect(cardWords({ kind: 'skip', stopId: 'a', nextId: null, deadline: 10_000 }, 'Coorg', 0)).toMatchObject({ title: 'Skip Coorg?', note: 'Skipping in 10 s' });
  });
  it('says it waits for the bike to move when it is not counting', () => {
    expect(cardWords({ kind: 'offTo', stopId: 'a', deadline: null, choosing: false }, 'Coorg', 0)!.note).toBe('Starts when you ride off');
    expect(cardWords({ kind: 'showLine', stopId: 'a', nextId: null, deadline: null }, 'Loop', 0)!.note).toBe('Loop');
  });
  it('offers the answers lib/legs understands, the main one first', () => {
    const answers = (p: LegPrompt) => cardWords(p, 'X', 0)!.actions.map((a) => a.answer);
    expect(answers({ kind: 'offTo', stopId: 'a', deadline: null, choosing: false })).toEqual(['go', 'notNow']);
    expect(answers({ kind: 'showLine', stopId: 'a', nextId: null, deadline: null })).toEqual(['yes', 'no']);
    expect(answers({ kind: 'skip', stopId: 'a', nextId: null, deadline: 1 })).toEqual(['keep', 'skip']);
    expect(answers({ kind: 'undo', stopId: 'a', until: 1 })).toEqual(['undo']);
  });
});

describe('showPlacesButton', () => {
  const stopped = { card: false, active: true, canChoose: true, ahead: 1, guiding: true };
  // The owner's gap: with no question open there was no way to head elsewhere.
  it('shows to a standing rider with no question, with places ahead or a leg to stop', () => {
    expect(showPlacesButton(stopped)).toBe(true);
    expect(showPlacesButton({ ...stopped, guiding: false })).toBe(true);
    expect(showPlacesButton({ ...stopped, ahead: 0 })).toBe(true);
  });
  it('stays away while moving, beside a question, without legs or with nothing to do', () => {
    for (const no of [{ canChoose: false }, { card: true }, { active: false }, { ahead: 0, guiding: false }]) expect(showPlacesButton({ ...stopped, ...no })).toBe(false);
  });
});

describe('placeRows', () => {
  it('lists only places on the map, saying which are done or passed through', () => {
    const point = { lat: 1, lng: 1 };
    expect(placeRows([{ id: 'a', name: 'A', point }, { id: 'b', name: 'Typed only' }, { id: 'c', name: 'C', point, via: true }, { id: 'd', name: 'D', point }, { id: 'e', name: 'E', point }], { a: 'arrived', d: 'skipped', e: 'reopened' })).toEqual([
      { id: 'a', name: 'A', sub: 'Reached' }, { id: 'c', name: 'C', sub: 'Pass through' }, { id: 'd', name: 'D', sub: 'Skipped' }, { id: 'e', name: 'E', sub: undefined },
    ]);
  });
});
