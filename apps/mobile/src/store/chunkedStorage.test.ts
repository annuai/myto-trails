import { describe, expect, it } from 'vitest';
import { chunked, type RawStorage } from './chunkedStorage';

/** A storage that, like Android's AsyncStorage, cannot read back a row over `limit` characters. */
function fake(limit: number) {
  const rows = new Map<string, string>();
  const s: RawStorage = {
    getItem: async (k) => { const v = rows.get(k); if (v !== undefined && v.length > limit) throw new Error('Row too big to fit into CursorWindow'); return v ?? null; },
    setItem: async (k, v) => { rows.set(k, v); },
    removeItem: async (k) => { rows.delete(k); },
  };
  return { s, rows };
}

describe('chunked storage', () => {
  // Bug: after a sync the rides list was over 2 MB, was written fine, and read back as nothing on the next launch (rides "all gone").
  it('reads back a value too big for one row', async () => {
    const big = JSON.stringify({ rides: Array.from({ length: 50 }, (_, i) => ({ id: `r${i}`, name: 'x'.repeat(20) })) });
    expect(big.length).toBeGreaterThan(1000);
    const plain = fake(100);
    await plain.s.setItem('k', big);
    await expect(plain.s.getItem('k')).rejects.toThrow(); // the plain storage cannot read it back
    const c = chunked(fake(100).s, 50);
    await c.setItem('k', big);
    expect(await c.getItem('k')).toBe(big);
  });

  it('keeps a small value in one plain row', async () => {
    const { s, rows } = fake(100); const c = chunked(s, 50);
    await c.setItem('k', '{"a":1}');
    expect(rows.get('k')).toBe('{"a":1}');
    expect(await c.getItem('k')).toBe('{"a":1}');
  });

  it('still reads a value written before chunking existed', async () => {
    const { s } = fake(1000); await s.setItem('k', '{"old":true}');
    expect(await chunked(s, 50).getItem('k')).toBe('{"old":true}');
  });

  it('overwrites an old oversized row that cannot be read', async () => {
    const { s } = fake(100); await s.setItem('k', 'z'.repeat(500));
    const c = chunked(s, 50);
    await c.setItem('k', 'y'.repeat(120));
    expect(await c.getItem('k')).toBe('y'.repeat(120));
  });

  // Bug: the unreadable old row made the read throw, the store never finished loading, and sync (which waits for it) never ran.
  it('treats a row it cannot read as empty instead of throwing', async () => {
    const { s } = fake(100); await s.setItem('k', 'z'.repeat(500));
    expect(await chunked(s, 50).getItem('k')).toBeNull();
  });

  it('reports a row it cannot read, naming the key', async () => {
    const { s } = fake(100); await s.setItem('myto-rides', 'z'.repeat(500));
    const seen: string[] = [];
    await chunked(s, 50, (k) => seen.push(k)).getItem('myto-rides');
    expect(seen).toEqual(['myto-rides']);
  });

  it('drops leftover pieces when the value shrinks, and on remove', async () => {
    const { s, rows } = fake(100); const c = chunked(s, 10);
    await c.setItem('k', 'a'.repeat(95)); expect(rows.size).toBe(11);
    await c.setItem('k', 'b'.repeat(25)); expect(rows.size).toBe(4); expect(await c.getItem('k')).toBe('b'.repeat(25));
    await c.setItem('k', 'tiny'); expect(rows.size).toBe(1);
    await c.setItem('k', 'c'.repeat(30)); await c.removeItem('k'); expect(rows.size).toBe(0);
  });

  it('reads nothing, not broken JSON, when a piece is missing', async () => {
    const { s, rows } = fake(100); const c = chunked(s, 10);
    await c.setItem('k', 'a'.repeat(35)); rows.delete('k\u00011');
    expect(await c.getItem('k')).toBeNull();
  });
});
