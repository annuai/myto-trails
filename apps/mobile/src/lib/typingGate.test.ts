import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canTypeNow, nextUnlocked, noteFieldShown } from './typingGate';

describe('canTypeNow', () => {
  it('is open when no ride is recording or waiting to be recovered', () => {
    expect(canTypeNow({ riding: false, unfinished: false, stopped: false })).toBe(true);
  });
  it('is closed while a ride is recording and the vehicle is not reliably stopped', () => {
    expect(canTypeNow({ riding: true, unfinished: false, stopped: false })).toBe(false);
  });
  it('opens while recording only when the vehicle is reliably stopped', () => {
    expect(canTypeNow({ riding: true, unfinished: false, stopped: true })).toBe(true);
  });
  it('stays closed when a ride was left unfinished (the phone may still be recording) until it is resumed and stopped', () => {
    expect(canTypeNow({ riding: false, unfinished: true, stopped: false })).toBe(false);
    expect(canTypeNow({ riding: true, unfinished: false, stopped: true })).toBe(true);
  });
  it('opens during a pause, unless the detector says the bike is moving all the same', () => {
    expect(canTypeNow({ riding: true, unfinished: false, stopped: false, paused: true, moving: false })).toBe(true);
    expect(canTypeNow({ riding: true, unfinished: false, stopped: false, paused: true, moving: true })).toBe(false);
  });
});

describe('noteFieldShown', () => {
  it('stays shown once typing was allowed, even when the vehicle starts moving', () => {
    expect(noteFieldShown({ open: true, canType: false, unlocked: true })).toBe(true);
  });
  it('is hidden while moving when typing was never allowed, and when closed', () => {
    expect(noteFieldShown({ open: true, canType: false, unlocked: false })).toBe(false);
    expect(noteFieldShown({ open: false, canType: true, unlocked: true })).toBe(false);
  });
  it('unlocks when typing is allowed while open, and re-locks on close', () => {
    expect(nextUnlocked(false, { open: true, canType: true })).toBe(true);
    expect(nextUnlocked(true, { open: true, canType: false })).toBe(true);
    expect(nextUnlocked(true, { open: false, canType: false })).toBe(false);
  });
});

// A destination sheet opened from a screen that forgot the gate let a rider search while moving.
describe('every destination search is gated', () => {
  const root = resolve(__dirname, '../..');
  const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : f.name.endsWith('.tsx') ? [join(root, dir, f.name)] : []));
  it('passes canType to each <DestinationSheet', () => {
    const uses = [...files('src'), ...files('app')].flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => /<DestinationSheet\s/.test(l)));
    expect(uses.length).toBeGreaterThanOrEqual(4);
    for (const use of uses) expect(use).toMatch(/\scanType=\{/);
  });
});

