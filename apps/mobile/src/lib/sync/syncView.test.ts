// Which sync screen the rider sees, and what is said when something needs them.

import { describe, expect, it } from 'vitest';
import { initialV2 } from './syncCoreV2';
import { syncProblems, syncView, type ViewInput } from './syncView';

const K = 'ab'.repeat(16), OTHER = 'cd'.repeat(16);
const v2 = initialV2('u', K);
const base: ViewInput = { signedIn: true, pending: null, cloud: { status: 'none' }, localKeyId: null, sync: { enabled: false, v2: null, migration: null } };
const view = (x: Partial<ViewInput>) => syncView({ ...base, ...x });
const some = (keyId: string) => ({ status: 'some' as const, keyId });
const on = { enabled: true, v2, migration: null };
const legacy = { enabled: true, v2: null, migration: null };

describe('syncView', () => {
  it('asks to sign in first', () => expect(view({ signedIn: false })).toBe('signed-out'));
  it('returns to an unconfirmed recovery code before anything else', () => {
    expect(view({ pending: { confirmed: false }, cloud: { status: 'error' } })).toBe('finish-setup');
    expect(view({ pending: { confirmed: true }, cloud: some(K), localKeyId: K, sync: on })).toBe('on');
  });
  it('offers setup when there is no cloud copy, also after one was removed', () => {
    expect(view({})).toBe('no-copy');
    expect(view({ sync: on, localKeyId: K })).toBe('no-copy');
  });
  it('gives riders on the old sync an update path, also when the server cannot be asked', () => {
    expect(view({ sync: legacy })).toBe('update-old');
    expect(view({ sync: legacy, cloud: { status: 'error' } })).toBe('update-old');
  });
  it('is locked without this cloud copy\'s key, including after a reset elsewhere', () => {
    expect(view({ cloud: some(K) })).toBe('locked');
    expect(view({ cloud: some(OTHER), localKeyId: K, sync: on })).toBe('locked');
    expect(view({ cloud: some(K), sync: legacy })).toBe('locked');
  });
  it('is on or off for an unlocked phone', () => {
    expect(view({ cloud: some(K), localKeyId: K, sync: on })).toBe('on');
    expect(view({ cloud: some(K), localKeyId: K, sync: { ...on, enabled: false } })).toBe('off');
    // Turned off before the sync state existed: turning on must not fall back to the old sync.
    expect(view({ cloud: some(K), localKeyId: K })).toBe('off');
  });
  it('is on while the first upload is still waiting', () => {
    const sync = { enabled: true, v2: null, migration: { keyId: K } };
    expect(view({ localKeyId: K, sync })).toBe('on');
  });
  it('trusts the phone while offline, and otherwise says it cannot check', () => {
    expect(view({ cloud: { status: 'error' }, localKeyId: K, sync: on })).toBe('on');
    expect(view({ cloud: { status: 'loading' } })).toBe('loading');
    expect(view({ cloud: { status: 'error' } })).toBe('unknown');
    expect(view({ cloud: { status: 'error' }, sync: on })).toBe('unknown');
  });
});

describe('syncProblems', () => {
  const state = { lastError: null, blocked: null, skipped: 0, held: 0, v2, migration: null };
  const text = (x: Partial<Parameters<typeof syncProblems>[0]>) => syncProblems({ ...state, ...x }).map((p) => p.text).join(' | ');

  it('says nothing when all is well', () => expect(syncProblems(state)).toEqual([]));
  it('names a full copy, held deletes, large and unreadable items', () => {
    expect(text({ blocked: 'quota' })).toContain('full');
    expect(text({ held: 2 })).toContain('2 items');
    expect(text({ skipped: 1 })).toContain('1 item is too large');
    expect(text({ v2: { ...v2, unreadable: ['ride:X'] } })).toContain('could not be read');
  });
  it('counts records from a newer app as read-only', () => {
    const newer = { ...v2, baseline: { 'trip:a': { hash: '', seq: 1, opaqueId: 'x', v: 99 }, 'trip:b': { hash: '', seq: 2, opaqueId: 'y', v: 1 } } };
    expect(text({ v2: newer })).toContain('1 item was saved by a newer version');
  });
  it('says a reset or removed cloud copy once', () => {
    const reset = text({ v2: { ...v2, problem: 'key_changed' }, lastError: 'Sync was reset. Unlock again.' });
    expect(reset).toBe('Sync was reset. Unlock again.');
    expect(text({ v2: { ...v2, problem: 'no_keyring' } })).toContain('removed');
  });
  it('shows the migration note once, and that the move is still going', () => {
    const migration = { step: 'push' as const, note: 'The old copy is kept.' };
    expect(text({ migration, lastError: 'The old copy is kept.' })).toBe('The old copy is kept.');
    expect(text({ migration: { step: 'upload' as const } })).toContain('Waiting to finish');
  });
});
