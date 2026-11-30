import { describe, expect, it } from 'vitest';
import { tripChecks } from './tripReadiness';

describe('trip checks', () => {
  it('says how many places today has', () => {
    expect(tripChecks({ places: 3, pack: { total: 0, done: 0 } })[0]).toMatchObject({ label: 'Places today', status: 'good', word: '3' });
    expect(tripChecks({ places: 0, pack: { total: 0, done: 0 } })[0]).toMatchObject({ status: 'caution', word: 'None chosen' });
  });
  it('counts the pack list, and says nothing is packed when there is no list', () => {
    expect(tripChecks({ pack: { total: 12, done: 12 } })[1]).toMatchObject({ label: 'Pack list', status: 'good', word: 'All packed' });
    expect(tripChecks({ pack: { total: 12, done: 9 } })[1]).toMatchObject({ status: 'caution', word: '9 of 12 packed' });
    expect(tripChecks({ pack: { total: 0, done: 0 } })[1]).toMatchObject({ status: 'caution', word: 'No list' });
  });
  it('never claims the ride is safe', () => {
    const words = tripChecks({ pack: { total: 1, done: 1 }, places: 1 }).map((c) => c.word.toLowerCase()).join(' ');
    expect(words).not.toMatch(/safe|ready to ride/);
  });
});
