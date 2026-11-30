import type { SyncBlobClass, SyncCollection, SyncData } from '@moto-trails/domain';
import type { Item } from './syncCore';

/** The field of a photo, voice note or document record that names its file in the cloud. The media queue (`media/`) writes it. */
export const MEDIA_BLOB_FIELD = 'mediaBlob';

/** One change to a bound store. `extra` is whatever the collection's file codec returned from `unpack` (a ride's points). */
export type BindingOp =
  | { type: 'put'; id: string; data: SyncData; updatedAt: number; extra?: unknown }
  | { type: 'remove'; id: string };

/**
 * A record whose bulk travels as an encrypted file (a ride's points, a trip's imported lines). The engine names the file, uploads it before
 * the record, and writes the name into the sealed data under `field`; the binding never sees file ids.
 */
export type FileCodec = {
  class: SyncBlobClass;
  field: string;
  /**
   * The record to seal and the file's bytes (null: no file) for an item as `list` gives it. Must be synchronous, and the same item must
   * always give the same bytes: the file is named by its contents, so a timestamp in the bytes (gzip's default) uploads it every time.
   */
  pack(item: Item): { data: SyncData; bytes: Uint8Array | null };
  /** The reverse: the whole data (as `list` gives it) and what `apply` needs beside it. With null bytes, `extra` is left out. */
  unpack(data: SyncData, bytes: Uint8Array | null): { data: SyncData; extra?: unknown };
  /** For files that are never removed from an item (a ride's points): a phone that has lost its copy keeps the server's file named. */
  keepWhenMissing?: boolean;
};

/**
 * What the rider removed on purpose (a store's own remove action). The held-delete guards let exactly these through; anything else
 * missing in bulk is still taken for a store that failed to load.
 */
export type Removals = {
  /** When the rider removed this item, if they did. */
  removedAt?(id: string): number | undefined;
  /** The item is here again: the note must not vouch for a later disappearance. */
  forgetRemoved?(id: string): void;
};

/**
 * How sync reads and writes one collection. Rules a binding must keep, because breaking one loses data on other phones:
 * - `ready` is false until the store has been read from the phone; the engine then does nothing at all.
 * - A record the rider never touched (a default licence, default settings) is not listed. A listed default would be sent as an edit.
 * - A one-record collection is never deleted by sync: to clear it, list it with its fields emptied.
 * - `list` and `get` agree, and an item put by `apply` is listed again; `put` keeps the local extra when `extra` is undefined.
 * - Unknown top-level fields are carried through. Normalising (one primary contact) is the binding's job.
 */
export type Binding = Removals & {
  collection: SyncCollection;
  ready(): boolean;
  list(): Item[];
  get(id: string): Item | undefined;
  /** All of a chunk's changes in one synchronous store write. */
  apply(ops: BindingOp[]): void;
  file?: FileCodec;
  /** File ids an item's own data names, for files something else uploads (journal media). The server keeps what a record names. */
  refs?(data: SyncData): string[];
};

/** The part of a persisted zustand store that `bindList` uses. */
export type BoundStore<S> = { getState(): S; setState(patch: Partial<S>): void; persist: { hasHydrated(): boolean } };

export type ListSpec<S, T> = {
  collection: SyncCollection;
  store: BoundStore<S>;
  rows(state: S): T[];
  write(rows: T[]): Partial<S>;
  idOf(row: T): string;
  /** Null for a row that does not sync (a sample ride). */
  toItem(row: T): Item | null;
  /** The row to store for a pulled record, keeping the fields of `current` that belong to this phone. */
  toRow(id: string, data: SyncData, updatedAt: number, current: T | undefined, extra: unknown): T;
  /** Where new rows go. By default at the end. */
  insert?(added: T[], kept: T[]): T[];
  file?: FileCodec;
  refs?: Binding['refs'];
  removals?: Removals;
};

/** A binding for a store that holds a list of records. */
export function bindList<S, T>(s: ListSpec<S, T>): Binding {
  const rows = () => s.rows(s.store.getState());
  const find = (id: string) => rows().find((r) => s.idOf(r) === id);
  return {
    collection: s.collection, file: s.file, refs: s.refs, ...s.removals,
    ready: () => s.store.persist.hasHydrated(),
    list: () => rows().flatMap((r) => s.toItem(r) ?? []),
    get: (id) => { const r = find(id); return (r === undefined ? null : s.toItem(r)) ?? undefined; },
    apply(ops) {
      const byId = new Map(ops.map((o) => [o.id, o]));
      const seen = new Set<string>();
      const kept = rows().flatMap((r): T[] => {
        const id = s.idOf(r), op = byId.get(id);
        if (!op) return [r];
        seen.add(id);
        return op.type === 'remove' ? [] : [s.toRow(id, op.data, op.updatedAt, r, op.extra)];
      });
      const added = [...byId.values()].flatMap((o) => (o.type === 'put' && !seen.has(o.id) ? [s.toRow(o.id, o.data, o.updatedAt, undefined, o.extra)] : []));
      s.store.setState(s.write(!added.length ? kept : s.insert ? s.insert(added, kept) : [...kept, ...added]));
    },
  };
}
