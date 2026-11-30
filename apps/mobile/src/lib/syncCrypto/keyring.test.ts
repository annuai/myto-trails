import { createHmac, hkdfSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { secureRandomBytes } from '../backup/crypto';
import { toBase64 } from '../backup/format';
import { SyncCryptoError } from './errors';
import { changePassphrase, changeRecoveryCode, createKeyring, parseKeyring, unlockWithPassphrase, unlockWithRecoveryCode, type Keyring } from './keyring';
import { deriveSyncKeys, opaqueId } from './keys';
import { formatRecoveryCode, parseRecoveryCode } from './recoveryCode';

vi.mock('expo-crypto', () => ({
  getRandomValues: (a: Uint8Array) => a.fill(7),
  // getRandomBytes falls back to Math.random in a bridgeless dev build, so sync keys must never come from it.
  getRandomBytes: () => { throw new Error('must not be used'); },
}));

const USER = '3f2b1c9a-0000-4000-8000-000000000001';
const PASS = 'correct horse battery';
const code = (c: string) => expect.objectContaining({ code: c });
let made: Awaited<ReturnType<typeof createKeyring>>;
const keyring = async () => (made ??= await createKeyring(USER, PASS));
const copy = (k: Keyring): any => JSON.parse(JSON.stringify(k));
const flip = (b64: string) => (b64[0] === 'A' ? 'B' : 'A') + b64.slice(1);

afterEach(() => vi.unstubAllGlobals());

describe('secure randomness', () => {
  it('uses the native expo-crypto generator when the engine has none (Hermes)', async () => {
    vi.stubGlobal('crypto', undefined);
    expect(await secureRandomBytes(4)).toEqual(new Uint8Array([7, 7, 7, 7]));
  });
});

describe('recovery code', () => {
  const bytes = Uint8Array.from({ length: 16 }, (_, i) => i * 17);
  it('shows 7 groups of 4 after the prefix and reads back', () => {
    const shown = formatRecoveryCode(bytes);
    expect(shown).toMatch(/^MYTO(-[0-9A-HJKMNP-TV-Z]{4}){7}$/);
    expect(parseRecoveryCode(shown)).toEqual(bytes);
  });
  it('ignores case, dashes, spaces and the prefix, and reads O, I and L as digits', () => {
    const shown = formatRecoveryCode(new Uint8Array(16));
    const groups = shown.slice(5);
    expect(parseRecoveryCode(groups.toLowerCase().replace(/-/g, ' '))).toEqual(new Uint8Array(16));
    expect(parseRecoveryCode(`  myto – ${groups.replace(/0/g, 'o')} `)).toEqual(new Uint8Array(16));
    const ones = formatRecoveryCode(new Uint8Array(16).fill(0x08));
    expect(parseRecoveryCode(ones.slice(5).replace(/1/g, 'l'))).toEqual(new Uint8Array(16).fill(0x08));
    expect(parseRecoveryCode(ones.slice(5).replace(/1/g, 'I'))).toEqual(new Uint8Array(16).fill(0x08));
  });
  it('catches typos, missing and extra characters, and foreign letters', () => {
    const body = formatRecoveryCode(bytes).slice(5).replace(/-/g, '');
    let caught = 0, tried = 0;
    for (let i = 0; i < body.length; i++) for (const ch of '0123456789ABCDEFGHJKMNPQRSTVWXYZ') {
      if (ch === body[i]) continue;
      tried++;
      try { parseRecoveryCode(body.slice(0, i) + ch + body.slice(i + 1)); } catch { caught++; }
    }
    expect(caught / tried).toBeGreaterThan(0.99);
    for (const bad of ['', body.slice(1), `${body}0`, `U${body.slice(1)}`, `!${body.slice(1)}`, `ABCD${body}`]) expect(() => parseRecoveryCode(bad)).toThrow(code('bad-recovery-code'));
  });
  it('refuses a code whose unused padding bits are set', () => {
    const body = formatRecoveryCode(new Uint8Array(16)).slice(5).replace(/-/g, '');
    expect(() => parseRecoveryCode(`${body.slice(0, 25)}1${body.slice(26)}`)).toThrow(code('bad-recovery-code'));
  });
});

describe('keyring', () => {
  it('unlocks with the passphrase and with the recovery code to the same key', async () => {
    const { keyring: ring, recoveryCode, key } = await keyring();
    expect(key.key).toHaveLength(32);
    expect(ring.keyId).toMatch(/^[0-9a-f]{32}$/);
    expect(ring.kdf).toEqual({ name: 'scrypt', pass: { N: 2 ** 15, r: 8, p: 1 }, rec: { N: 2 ** 12, r: 8, p: 1 } });
    expect(await unlockWithPassphrase(copy(ring), USER, PASS)).toEqual(key);
    expect(await unlockWithRecoveryCode(copy(ring), USER, recoveryCode.toLowerCase())).toEqual(key);
    expect(JSON.stringify(ring)).not.toContain(toBase64(key.key));
    expect(JSON.stringify(ring).length).toBeLessThan(4096);
  });
  it('treats a composed and a decomposed passphrase as the same', async () => {
    const { keyring: ring, key } = await createKeyring(USER, 'café on the ghats');
    expect(await unlockWithPassphrase(ring, USER, 'café on the ghats')).toEqual(key);
  });
  it('makes a new key, id, salts, nonces and code every time', async () => {
    const a = await keyring(), b = await createKeyring(USER, PASS);
    expect(b.key.key).not.toEqual(a.key.key);
    expect(b.recoveryCode).not.toEqual(a.recoveryCode);
    const parts = (k: Keyring) => [k.keyId, k.pass.salt, k.pass.nonce, k.rec.salt, k.rec.nonce];
    expect(new Set([...parts(a.keyring), ...parts(b.keyring)]).size).toBe(10);
  });
  it('refuses a short passphrase', async () => {
    await expect(createKeyring(USER, 'ninechars')).rejects.toEqual(code('weak-passphrase'));
    // ten UTF-16 units, but five characters
    await expect(createKeyring(USER, '\u{1F3CD}'.repeat(5))).rejects.toEqual(code('weak-passphrase'));
  });
  it('refuses a user id that could blur the authenticated context', async () => {
    for (const bad of ['', 'a|pass', 'a b', 'é', 'x'.repeat(129)]) await expect(createKeyring(bad, PASS)).rejects.toEqual(code('bad-input'));
  });
  it('fails on a wrong passphrase or code', async () => {
    const { keyring: ring } = await keyring();
    await expect(unlockWithPassphrase(ring, USER, `${PASS}!`)).rejects.toEqual(code('wrong-secret'));
    await expect(unlockWithRecoveryCode(ring, USER, formatRecoveryCode(new Uint8Array(16)))).rejects.toEqual(code('wrong-secret'));
    await expect(unlockWithRecoveryCode(ring, USER, 'MYTO-1234')).rejects.toEqual(code('bad-recovery-code'));
  });
  it('is bound to the rider, the key id, the slot and every stored byte', async () => {
    const { keyring: ring } = await keyring();
    const tries: ((k: any) => void)[] = [
      (k) => { k.keyId = '0'.repeat(32); },
      (k) => { k.pass.salt = flip(k.pass.salt); },
      (k) => { k.pass.nonce = flip(k.pass.nonce); },
      (k) => { k.pass.ct = flip(k.pass.ct); },
      (k) => { k.pass = k.rec; },
      (k) => { k.kdf.pass.N = 2 ** 16; },
    ];
    for (const t of tries) { const k = copy(ring); t(k); await expect(unlockWithPassphrase(k, USER, PASS)).rejects.toEqual(code('wrong-secret')); }
    await expect(unlockWithPassphrase(ring, 'someone-else', PASS)).rejects.toEqual(code('wrong-secret'));
  });
  it('rejects a hostile or malformed keyring before running scrypt', async () => {
    const { keyring: ring } = await keyring();
    const edits: ((k: any) => void)[] = [
      // downgrade
      (k) => { k.kdf.pass.N = 2 ** 14; }, (k) => { k.kdf.pass.N = 2; }, (k) => { k.kdf.rec.N = 2 ** 11; }, (k) => { k.kdf.pass.r = 1; },
      // memory and time exhaustion
      (k) => { k.kdf.pass.N = 2 ** 18; }, (k) => { k.kdf.pass.N = 2 ** 30; }, (k) => { k.kdf.rec.N = 2 ** 30; }, (k) => { k.kdf.pass.r = 1 << 20; }, (k) => { k.kdf.pass.p = 1000; }, (k) => { k.kdf.rec.p = 2; },
      // types and shape
      (k) => { k.kdf.pass.N = '32768'; }, (k) => { k.kdf.pass.N = 40000; }, (k) => { k.kdf.pass.N = 32768.5; }, (k) => { k.kdf.pass.dkLen = 1; }, (k) => { k.kdf.name = 'pbkdf2'; }, (k) => { delete k.kdf.rec; },
      (k) => { k.keyId = 'A'.repeat(32); }, (k) => { k.keyId = `${'0'.repeat(30)}|r`; }, (k) => { k.keyId = 5; },
      (k) => { k.pass.salt = 'AAAA'; }, (k) => { k.pass.nonce = 'A'.repeat(1 << 20); }, (k) => { k.pass.ct = `${k.pass.ct.slice(0, -1)}!`; }, (k) => { k.rec.ct = 1; }, (k) => { delete k.rec; }, (k) => { k.extra = 1; }, (k) => { k.pass.extra = 1; }, (k) => { k.v = 0; }, (k) => { k.v = '1'; },
    ];
    for (const e of edits) { const k = copy(ring); e(k); expect(() => parseKeyring(k), e.toString()).toThrow(code('bad-keyring')); await expect(unlockWithPassphrase(k, USER, PASS)).rejects.toEqual(code('bad-keyring')); }
    for (const junk of [null, undefined, 1, 'x', [], {}, JSON.parse('{"__proto__":{"v":1}}')]) expect(() => parseKeyring(junk)).toThrow(SyncCryptoError);
    expect(() => parseKeyring({ ...copy(ring), v: 2 })).toThrow(code('newer-version'));
  });
  it('accepts a raised cost up to the cap', async () => {
    const k = copy((await keyring()).keyring); k.kdf.pass.N = 2 ** 17; k.kdf.rec.N = 2 ** 15;
    expect(parseKeyring(k).kdf.pass.N).toBe(2 ** 17);
  });
  it('changes the passphrase without changing the key or the recovery code', async () => {
    const { keyring: ring, recoveryCode, key } = await keyring();
    const next = await changePassphrase(ring, key, 'a brand new passphrase');
    expect(next.keyId).toBe(ring.keyId);
    expect(next.rec).toEqual(ring.rec);
    expect(next.pass.salt).not.toBe(ring.pass.salt);
    expect(next.pass.nonce).not.toBe(ring.pass.nonce);
    expect(await unlockWithPassphrase(next, USER, 'a brand new passphrase')).toEqual(key);
    expect(await unlockWithRecoveryCode(next, USER, recoveryCode)).toEqual(key);
    await expect(unlockWithPassphrase(next, USER, PASS)).rejects.toEqual(code('wrong-secret'));
    await expect(changePassphrase(ring, key, 'short')).rejects.toEqual(code('weak-passphrase'));
  });
  it('keeps a raised cost when the passphrase changes', async () => {
    const { keyring: ring, key } = await keyring();
    const raised = copy(ring); raised.kdf.pass.N = 2 ** 16;
    expect((await changePassphrase(raised, key, 'a brand new passphrase')).kdf.pass.N).toBe(2 ** 16);
  });
  it('replaces the recovery code', async () => {
    const { keyring: ring, recoveryCode, key } = await keyring();
    const next = await changeRecoveryCode(ring, key);
    expect(next.keyring.pass).toEqual(ring.pass);
    expect(await unlockWithRecoveryCode(next.keyring, USER, next.recoveryCode)).toEqual(key);
    await expect(unlockWithRecoveryCode(next.keyring, USER, recoveryCode)).rejects.toEqual(code('wrong-secret'));
  });
  it('will not rewrap a key into the keyring of another cloud copy', async () => {
    const { keyring: ring, key } = await keyring();
    await expect(changePassphrase(ring, { ...key, keyId: '1'.repeat(32) }, PASS)).rejects.toEqual(code('key-changed'));
    await expect(changeRecoveryCode(ring, { ...key, keyId: '1'.repeat(32) })).rejects.toEqual(code('key-changed'));
    await expect(changePassphrase(ring, { ...key, key: new Uint8Array(5) }, PASS)).rejects.toEqual(code('bad-input'));
  });
});

describe('subkeys and opaque ids', () => {
  const unlocked = { userId: USER, keyId: 'ab'.repeat(16), key: Uint8Array.from({ length: 32 }, (_, i) => i) };
  it('are HKDF-SHA256 subkeys, checked against node', () => {
    const k = deriveSyncKeys(unlocked);
    for (const name of ['rec', 'blob', 'id', 'mac'] as const) expect(Buffer.from(k[name])).toEqual(Buffer.from(hkdfSync('sha256', unlocked.key, new Uint8Array(0), `myto-sync|hkdf|1|${name}`, 32)));
    expect(() => deriveSyncKeys({ ...unlocked, key: new Uint8Array(31) })).toThrow(code('bad-input'));
    expect(() => deriveSyncKeys({ ...unlocked, userId: 'a|b' })).toThrow(code('bad-input'));
  });
  it('maps one record to one 26-character id on every phone, and never leaks the local id', () => {
    const k = deriveSyncKeys(unlocked);
    const id = opaqueId(k, 'ride', 'lx3k-abc');
    expect(id).toMatch(/^[0-9A-Z]{26}$/);
    expect(opaqueId(deriveSyncKeys(unlocked), 'ride', 'lx3k-abc')).toBe(id);
    // first 130 bits of HMAC-SHA256(id key, "collection|localId"), in Crockford base32
    const mac = createHmac('sha256', k.id).update('ride|lx3k-abc').digest();
    const bits = [...mac].map((b) => b.toString(2).padStart(8, '0')).join('');
    expect(id).toBe(Array.from({ length: 26 }, (_, i) => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[parseInt(bits.slice(i * 5, i * 5 + 5), 2)]).join(''));
    expect(opaqueId(k, 'trip', 'lx3k-abc')).not.toBe(id);
    expect(opaqueId(deriveSyncKeys({ ...unlocked, key: new Uint8Array(32) }), 'ride', 'lx3k-abc')).not.toBe(id);
  });
  it('refuses input that could make two records share an id', () => {
    const k = deriveSyncKeys(unlocked);
    for (const [c, id] of [['ride|x', 'y'], ['Ride', 'y'], ['', 'y'], ['ride', ''], ['ride', '\ud800']]) expect(() => opaqueId(k, c, id)).toThrow(code('bad-input'));
  });
});
