import { gzipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { sealRecord as seal } from '../backup/crypto';
import { fromBase64, toBase64 } from '../backup/format';
import { deriveSyncKeys, opaqueId, recordAad } from './keys';
import { MAX_ENC_CHARS, openRecord, sealRecord, type RecordPlain } from './records';

const unlocked = { userId: 'rider-1', keyId: 'ab'.repeat(16), key: new Uint8Array(32).fill(3) };
const keys = deriveSyncKeys(unlocked);
const code = (c: string) => expect.objectContaining({ code: c });
const plain: RecordPlain = { localId: 'r1', v: 1, updatedAt: 1000, data: { name: 'Ghats \u{1F3CD} ride', km: 42.5, tags: ['a'] } };
/** Seals any bytes under a record's real context, as a buggy phone holding the key could. */
const forge = async (bytes: Uint8Array, v = 1) => {
  const id = opaqueId(keys, 'ride', 'r1');
  return { c: 'ride', id, v, enc: toBase64(await seal(keys.rec, bytes, recordAad(keys, 'ride', id, v))) };
};
const forgeJson = (o: unknown) => forge(gzipSync(strToU8(JSON.stringify(o))));

describe('records', () => {
  it('round-trips and hides the content and the local id', async () => {
    const env = await sealRecord(keys, 'ride', plain);
    expect(env).toMatchObject({ c: 'ride', v: 1, id: opaqueId(keys, 'ride', 'r1') });
    expect(Object.keys(env).sort()).toEqual(['c', 'enc', 'id', 'v']);
    expect(Buffer.from(env.enc, 'base64').toString('latin1')).not.toContain('Ghats');
    expect(openRecord(keys, env)).toEqual(plain);
  });
  it('authenticates exactly the context the design names', () => {
    expect(recordAad(keys, 'ride', 'X', 2)).toBe(`myto-sync|r1|rider-1|ride|X|2|${unlocked.keyId}`);
  });
  it('uses a fresh nonce every time', async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) seen.add(toBase64(fromBase64((await sealRecord(keys, 'ride', plain)).enc).slice(0, 24)));
    expect(seen.size).toBe(20);
  });
  it('cannot be moved to another record, collection, version, rider or key', async () => {
    const env = await sealRecord(keys, 'ride', plain);
    for (const bad of [{ ...env, id: opaqueId(keys, 'ride', 'r2') }, { ...env, c: 'trip' }, { ...env, v: 2 }]) expect(() => openRecord(keys, bad)).toThrow(code('corrupt'));
    for (const other of [{ ...unlocked, userId: 'rider-2' }, { ...unlocked, keyId: 'cd'.repeat(16) }, { ...unlocked, key: new Uint8Array(32) }]) expect(() => openRecord(deriveSyncKeys(other), env)).toThrow(code('corrupt'));
  });
  it('rejects changed, cut or junk ciphertext', async () => {
    const env = await sealRecord(keys, 'ride', plain);
    const bytes = fromBase64(env.enc);
    for (const at of [0, 30, bytes.length - 1]) { const b = bytes.slice(); b[at] ^= 1; expect(() => openRecord(keys, { ...env, enc: toBase64(b) })).toThrow(code('corrupt')); }
    for (const enc of ['', 'AAAA', '!!!!', toBase64(bytes.slice(0, -1)), 'A'.repeat(MAX_ENC_CHARS + 4), 5 as unknown as string, undefined as unknown as string]) expect(() => openRecord(keys, { ...env, enc })).toThrow(code('corrupt'));
    expect(() => openRecord(keys, { ...env, id: 'x|y' })).toThrow(code('corrupt'));
    expect(() => openRecord(keys, { ...env, v: 1.5 })).toThrow(code('corrupt'));
    expect(() => openRecord(keys, null as never)).toThrow(code('corrupt'));
  });
  it('rejects an authentic record whose contents are wrong', async () => {
    for (const o of [null, [], 'x', { ...plain, localId: 'r2' }, { ...plain, localId: 7 }, { ...plain, v: 2 }, { ...plain, updatedAt: 'x' }, { ...plain, data: [] }, { ...plain, data: null }]) {
      const env = await forgeJson(o);
      expect(() => openRecord(keys, env), JSON.stringify(o)).toThrow(code('corrupt'));
    }
    for (const bytes of [strToU8('not gzip at all, but long enough'), gzipSync(strToU8('{')), new Uint8Array(0)]) {
      const env = await forge(bytes);
      expect(() => openRecord(keys, env)).toThrow(code('corrupt'));
    }
  });
  it('refuses to inflate a bomb', async () => {
    const env = await forge(gzipSync(new Uint8Array(8 * 1024 * 1024)));
    expect(() => openRecord(keys, env)).toThrow(code('too-large'));
    // a trailer that understates the size must not get a truncated record accepted
    const lying = gzipSync(strToU8(JSON.stringify(plain))); lying.set([4, 0, 0, 0], lying.length - 4);
    const env2 = await forge(lying);
    expect(() => openRecord(keys, env2)).toThrow(code('corrupt'));
  });
  it('refuses to seal what is invalid or too large', async () => {
    for (const bad of [{ ...plain, v: 0 }, { ...plain, v: 40000 }, { ...plain, updatedAt: NaN }, { ...plain, localId: '' }, { ...plain, data: [] as never }]) await expect(sealRecord(keys, 'ride', bad)).rejects.toEqual(code('bad-input'));
    await expect(sealRecord(keys, 'a|b', plain)).rejects.toEqual(code('bad-input'));
    await expect(sealRecord(keys, 'ride', { ...plain, data: { big: 'x'.repeat(2 * 1024 * 1024) } })).rejects.toEqual(code('too-large'));
    const noise = Array.from({ length: 8000 }, () => Math.random().toString(36).slice(2)).join('');
    await expect(sealRecord(keys, 'ride', { ...plain, data: { noise } })).rejects.toEqual(code('too-large'));
  });
});
