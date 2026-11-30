import { createHash, createHmac, randomBytes } from 'node:crypto';
import { SYNC_V2_LIMITS } from '@moto-trails/domain';
import { describe, expect, it } from 'vitest';
import { BLOB_CHUNK_BYTES as CHUNK, MAX_BLOB_BYTES, blobIdOf, decryptBlob, encryptBlob, encryptedBlobSize } from './blobs';
import { deriveSyncKeys } from './keys';
import { concat, memoryReader, memorySink } from './testIo';

const unlocked = { userId: 'rider-1', keyId: 'ab'.repeat(16), key: new Uint8Array(32).fill(3) };
const keys = deriveSyncKeys(unlocked);
const code = (c: string) => expect.objectContaining({ code: c });
const FRAME = 24 + CHUNK + 16;
const file = (n: number) => new Uint8Array(randomBytes(n));

async function sealed(plain: Uint8Array, k = keys) {
  const { blobId } = await blobIdOf(k, memoryReader(plain));
  const out = memorySink();
  const { bytes } = await encryptBlob(k, blobId, memoryReader(plain), out.sink);
  return { blobId, bytes, enc: out.bytes(), state: out.state };
}
/** Opening must fail, discard the output and never commit it. */
async function refused(enc: Uint8Array, blobId: string, k = keys, error = 'corrupt') {
  const out = memorySink();
  await expect(decryptBlob(k, blobId, memoryReader(enc), out.sink)).rejects.toEqual(code(error));
  expect(out.state).toEqual({ committed: false, discarded: true });
}
const frames = (enc: Uint8Array) => { const out: Uint8Array[] = []; for (let o = 4; o < enc.length; o += FRAME) out.push(enc.slice(o, o + FRAME)); return out; };
const join = (...f: Uint8Array[]) => concat([new TextEncoder().encode('MYB1'), ...f]);

describe('blobs', () => {
  it.each([0, 1, CHUNK - 1, CHUNK, CHUNK + 1, 3 * CHUNK, 3 * CHUNK + 7])('round-trips %i bytes', async (n) => {
    const plain = file(n);
    const s = await sealed(plain);
    expect(s.state.committed).toBe(true);
    expect(s.enc.length).toBe(s.bytes);
    expect(s.bytes).toBe(encryptedBlobSize(n));
    expect(new TextDecoder('latin1').decode(s.enc.slice(0, 4))).toBe('MYB1');
    const out = memorySink();
    expect(await decryptBlob(keys, s.blobId, memoryReader(s.enc, 1000), out.sink)).toEqual({ bytes: n });
    expect(out.state.committed).toBe(true);
    expect(Buffer.from(out.bytes()).equals(Buffer.from(plain))).toBe(true);
  });
  it('names a file by a keyed hash of its contents', async () => {
    const plain = file(CHUNK + 5);
    const { blobId, bytes } = await blobIdOf(keys, memoryReader(plain, 333));
    expect(bytes).toBe(plain.length);
    expect(blobId).toMatch(/^[0-9A-Z]{26}$/);
    expect((await blobIdOf(keys, memoryReader(plain))).blobId).toBe(blobId);
    const mac = createHmac('sha256', keys.mac).update(createHash('sha256').update(plain).digest()).digest();
    expect(blobId[0]).toBe('0123456789ABCDEFGHJKMNPQRSTVWXYZ'[mac[0] >> 3]);
    expect((await blobIdOf(deriveSyncKeys({ ...unlocked, key: new Uint8Array(32) }), memoryReader(plain))).blobId).not.toBe(blobId);
  });
  it('uses a fresh nonce for every frame of every encryption', async () => {
    const plain = new Uint8Array(3 * CHUNK);
    const nonces = [...frames((await sealed(plain)).enc), ...frames((await sealed(plain)).enc)].map((f) => Buffer.from(f.slice(0, 24)).toString('hex'));
    expect(new Set(nonces).size).toBe(6);
  });
  it('catches truncation, extension, reordering, dropping and repeating of chunks', async () => {
    const s = await sealed(file(2 * CHUNK + 100));
    const [a, b, c] = frames(s.enc);
    for (const bad of [join(a, b), join(a), join(), join(b, a, c), join(a, c), join(a, a, b, c), join(a, b, c, c), join(a, b, c.slice(0, -1)), s.enc.slice(0, 3), new Uint8Array(0), concat([s.enc, new Uint8Array(1)]), join(a, b, c.slice(0, 20))]) await refused(bad, s.blobId);
  });
  it('catches a cut at a chunk boundary when the file is a whole number of chunks', async () => {
    const s = await sealed(file(2 * CHUNK));
    await refused(join(frames(s.enc)[0]), s.blobId);
  });
  it('catches changed bytes, a wrong magic, and chunks of another file, rider or key', async () => {
    const plain = file(CHUNK + 9);
    const s = await sealed(plain), other = await sealed(file(CHUNK + 9));
    for (const at of [0, 4, 40, s.enc.length - 1]) { const bad = s.enc.slice(); bad[at] ^= 1; await refused(bad, s.blobId); }
    await refused(join(frames(s.enc)[0], frames(other.enc)[1]), s.blobId);
    await refused(s.enc, other.blobId);
    await refused(s.enc, s.blobId, deriveSyncKeys({ ...unlocked, userId: 'rider-2' }));
    await refused(s.enc, s.blobId, deriveSyncKeys({ ...unlocked, key: new Uint8Array(32) }));
  });
  it('refuses a blob id that could blur the authenticated context', async () => {
    await refused(new Uint8Array(0), 'A|0|1', keys, 'bad-input');
    await expect(encryptBlob(keys, 'short', memoryReader(file(1)), memorySink().sink)).rejects.toEqual(code('bad-input'));
  });
  it('refuses a file that changed between naming and sealing', async () => {
    const { blobId } = await blobIdOf(keys, memoryReader(file(100)));
    const out = memorySink();
    await expect(encryptBlob(keys, blobId, memoryReader(file(100)), out.sink)).rejects.toEqual(code('file-changed'));
    expect(out.state).toEqual({ committed: false, discarded: true });
  });
  it('refuses an authentic blob stored under the wrong content name', async () => {
    // what the end check is for: every frame authenticates for this id, but the contents are not what the id says
    const { xchacha20poly1305 } = await import('@noble/ciphers/chacha.js');
    const id = '0'.repeat(26), nonce = file(24);
    const aad = new TextEncoder().encode(`myto-blob|1|rider-1|${id}|0|1`);
    await refused(join(concat([nonce, xchacha20poly1305(keys.blob, nonce, aad).encrypt(file(10))])), id);
  });
  it('limits the size both ways', async () => {
    // the largest file must still fit the server's limit once encrypted
    expect(encryptedBlobSize(MAX_BLOB_BYTES)).toBeLessThanOrEqual(SYNC_V2_LIMITS.maxBlobBytes);
    expect(encryptedBlobSize(MAX_BLOB_BYTES + 1)).toBeGreaterThan(SYNC_V2_LIMITS.maxBlobBytes - 40);
    const largest = await sealed(new Uint8Array(MAX_BLOB_BYTES));
    expect(await decryptBlob(keys, largest.blobId, memoryReader(largest.enc), memorySink().sink)).toEqual({ bytes: MAX_BLOB_BYTES });
    await expect(blobIdOf(keys, memoryReader(new Uint8Array(MAX_BLOB_BYTES + 1)))).rejects.toEqual(code('too-large'));
    const out = memorySink();
    await expect(encryptBlob(keys, '0'.repeat(26), memoryReader(new Uint8Array(MAX_BLOB_BYTES + 1)), out.sink)).rejects.toEqual(code('too-large'));
    expect(out.state.discarded).toBe(true);
    let sent = 0;
    // an endless download must stop at the limit, not fill the phone
    const endless = { read: async (n: number) => { sent += n; if (sent > 4 * MAX_BLOB_BYTES) throw new Error('kept reading'); return new Uint8Array(n); } };
    await expect(decryptBlob(keys, '0'.repeat(26), endless, memorySink().sink)).rejects.toEqual(code('corrupt'));
  });
  it('discards the output and keeps the real error when the disk fails', async () => {
    const s = await sealed(file(10));
    for (const failing of ['write', 'commit'] as const) {
      const out = memorySink();
      const sink = { ...out.sink, [failing]: async () => { throw new Error('disk full'); } };
      await expect(decryptBlob(keys, s.blobId, memoryReader(s.enc), sink)).rejects.toThrow('disk full');
      expect(out.state.discarded).toBe(true);
    }
    const sink = { ...memorySink().sink, write: async () => { throw new Error('disk full'); }, discard: () => { throw new Error('cannot delete'); } };
    await expect(decryptBlob(keys, s.blobId, memoryReader(s.enc), sink)).rejects.toThrow('disk full');
  });
});
