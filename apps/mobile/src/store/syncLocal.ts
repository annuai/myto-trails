// What encrypted sync must remember beside the stores themselves (lib/sync/bindings).

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SettingStamp, SyncCollection, SyncData } from '@moto-trails/domain';
import type { Removals } from '@/lib/sync/binding';
import { storage } from './persist';

type State = {
  /** When each synced setting was last changed, by its sync key. A setting with no stamp was never changed since stamps began. */
  stamps: Record<string, number>;
  /** Settings another phone sent that this version cannot hold, kept so they are sent back unchanged. */
  unknownSettings: Record<string, SettingStamp>;
  /** Fields a newer app added to a record whose store has no room for them, by `collection` or `collection:id`. */
  carry: Record<string, SyncData>;
  /**
   * Items the rider removed, `collection:id` to when. Without it sync cannot tell the last two contacts removed from a list that failed
   * to load, and would bring them back (`held`).
   */
  removed: Record<string, number>;
  reset: () => void;
};

/** Per-phone bookkeeping of encrypted sync. */
export const useSyncLocal = create<State>()(
  persist(
    (set) => ({ stamps: {}, unknownSettings: {}, carry: {}, removed: {}, reset: () => set({ stamps: {}, unknownSettings: {}, carry: {}, removed: {} }) }),
    { name: 'myto-sync-local', storage },
  ),
);

/** A phone that never syncs would otherwise keep one entry for everything ever removed; the oldest are dropped. */
const MAX_REMOVED = 5000;

/**
 * Called by a store's own remove action, and only there (never by sync's writes, a wipe or an import). Call it right before the write
 * that removes the items: an edit watcher that scans in between sees them still there and forgets the note.
 */
export function noteRemoved(collection: SyncCollection, ids: string[], now = Date.now()): void {
  if (!ids.length) return;
  const all = Object.entries({ ...useSyncLocal.getState().removed, ...Object.fromEntries(ids.map((id) => [`${collection}:${id}`, now])) });
  useSyncLocal.setState({ removed: Object.fromEntries(all.length > MAX_REMOVED ? all.sort((a, b) => b[1] - a[1]).slice(0, MAX_REMOVED) : all) });
}

/** What a sync binding asks about deliberate removals in its collection. */
export const removalsOf = (collection: SyncCollection): Removals => ({
  removedAt: (id) => useSyncLocal.getState().removed?.[`${collection}:${id}`],
  forgetRemoved: (id) => {
    const { [`${collection}:${id}`]: had, ...rest } = useSyncLocal.getState().removed ?? {};
    if (had !== undefined) useSyncLocal.setState({ removed: rest });
  },
});
