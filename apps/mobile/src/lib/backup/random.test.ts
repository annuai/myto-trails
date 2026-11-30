// Backup salts and nonces, and sign-in verifiers, must come from the system's secure generator even where the engine has none (Hermes).

import { afterEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: 0 }));
vi.mock('expo-crypto', () => ({
  // getRandomBytes answers with Math.random in a development build without the old bridge, so it must never be used.
  getRandomBytes: () => { throw new Error('must not be used'); },
  getRandomValues: (out: Uint8Array) => { native.calls += 1; return out.fill(7); },
}));

import { randomBytes } from './crypto';

afterEach(() => { vi.unstubAllGlobals(); });

describe('randomBytes', () => {
  it('uses the native secure generator when the engine has no crypto', async () => {
    vi.stubGlobal('crypto', undefined);
    expect(Array.from(await randomBytes(4))).toEqual([7, 7, 7, 7]);
    expect(native.calls).toBe(1);
  });
});
