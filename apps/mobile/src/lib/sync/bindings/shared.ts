import { isSyncOpaqueId, type SyncCollection, type SyncData } from '@moto-trails/domain';
import { useSyncLocal } from '@/store/syncLocal';
import { MEDIA_BLOB_FIELD, type Binding } from '../binding';

export { MEDIA_BLOB_FIELD };

/** A record without the fields that are undefined, as it would come back from the server. */
export const clean = (o: object): SyncData => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export const isObject = (v: unknown): v is SyncData => typeof v === 'object' && v !== null && !Array.isArray(v);

export const hydrated = (...stores: { persist: { hasHydrated(): boolean } }[]) => () => stores.every((s) => s.persist.hasHydrated());

export const mediaRefs: NonNullable<Binding['refs']> = (data) => (isSyncOpaqueId(data[MEDIA_BLOB_FIELD]) ? [data[MEDIA_BLOB_FIELD]] : []);
/** A record from a phone that has not uploaded the file must not make this one forget the file's name. */
export const keepMedia = (data: SyncData, current: object | undefined): SyncData => {
  const have = (current as SyncData | undefined)?.[MEDIA_BLOB_FIELD];
  return have !== undefined && data[MEDIA_BLOB_FIELD] === undefined ? { ...data, [MEDIA_BLOB_FIELD]: have } : data;
};

export const carried = (key: string): SyncData => useSyncLocal.getState().carry[key] ?? {};
export function setCarried(key: string, rest: SyncData): void {
  const { carry } = useSyncLocal.getState();
  const { [key]: old, ...others } = carry;
  if (!Object.keys(rest).length) { if (old) useSyncLocal.setState({ carry: others }); return; }
  useSyncLocal.setState({ carry: { ...others, [key]: rest } });
}

/** What a removed record is sent as: sync cannot delete a one-record collection, and an empty record is never sent. */
export const EMPTIED = { cleared: true } as const;

/**
 * A collection with one record, named after the collection. `read` returns null for a record the rider never touched. Deletes are
 * ignored: a record is cleared by sending it emptied, and the next scan sends this phone's copy again.
 */
export function single(s: {
  collection: SyncCollection;
  stores: { persist: { hasHydrated(): boolean } }[];
  read(): { data: SyncData; updatedAt?: number } | null;
  write(data: SyncData, updatedAt: number): void;
}): Binding {
  const list = () => { const r = s.read(); return r ? [{ id: s.collection as string, ...r }] : []; };
  return {
    collection: s.collection,
    ready: hydrated(...s.stores),
    list,
    get: (id) => (id === s.collection ? list()[0] : undefined),
    apply(ops) { for (const op of ops) if (op.type === 'put' && op.id === s.collection) s.write(op.data, op.updatedAt); },
  };
}
