// Storage that splits one big value over several rows.

export type RawStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

/**
 * Characters per row. Android's AsyncStorage cannot read back a row over about 2 MB ("Row too big to fit into CursorWindow"): the write
 * succeeds, then the next launch reads nothing and the whole rides list looks empty. 400k characters stays well under that even if
 * every character took 3 bytes.
 */
export const CHUNK_CHARS = 400_000;

/** Marks a row as "the value is in N more rows". A plain JSON value never starts with this, so older unsplit values still read. */
const HEAD = '\u0001chunks:';
const part = (key: string, i: number) => `${key}\u0001${i}`;

/** Wraps a storage so values over `size` characters are split over several rows and joined again on read. */
export function chunked(base: RawStorage, size = CHUNK_CHARS, onError?: (key: string, error: unknown) => void): RawStorage {
  const count = async (key: string): Promise<number> => {
    const head = await base.getItem(key).catch(() => null); // an old oversized row cannot be read; it is about to be overwritten anyway
    return head?.startsWith(HEAD) ? Number(head.slice(HEAD.length)) || 0 : 0;
  };
  return {
    async getItem(key) {
      // A row that cannot be read (the old oversized one) counts as empty: if the read throws, the store never finishes loading and sync,
      // which waits for every store, never runs ("last synced: not yet" for good). The next save overwrites the row.
      // It is reported (`onError`): a swallowed read error looks like "the rider has no rides", and nothing else would ever show it.
      const read = (k: string) => base.getItem(k).catch((e: unknown) => { onError?.(k, e); return null; });
      const head = await read(key);
      if (head === null || !head.startsWith(HEAD)) return head;
      const n = Number(head.slice(HEAD.length)) || 0;
      const parts: string[] = [];
      for (let i = 0; i < n; i++) {
        const p = await read(part(key, i));
        if (p === null) return null; // a missing piece: better empty than a half-read, broken JSON document
        parts.push(p);
      }
      return parts.join('');
    },
    async setItem(key, value) {
      const before = await count(key);
      if (value.length <= size) { await base.setItem(key, value); for (let i = 0; i < before; i++) await base.removeItem(part(key, i)); return; }
      const n = Math.ceil(value.length / size);
      // Pieces first, the head last: a write cut short leaves the old head pointing at a complete set, never at a half-written one.
      for (let i = 0; i < n; i++) await base.setItem(part(key, i), value.slice(i * size, (i + 1) * size));
      await base.setItem(key, `${HEAD}${n}`);
      for (let i = n; i < before; i++) await base.removeItem(part(key, i));
    },
    async removeItem(key) {
      const before = await count(key);
      await base.removeItem(key);
      for (let i = 0; i < before; i++) await base.removeItem(part(key, i));
    },
  };
}
