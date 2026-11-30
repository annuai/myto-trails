import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { upgradeSyncStore, type SyncStoreState } from '@/lib/sync/migrateLegacy';
import { initialState } from '@/lib/sync/syncCore';
import { bigStorage } from './persist';

const newDeviceId = () => `phone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const clean = (deviceId: string): SyncStoreState => ({ ...initialState(deviceId), v2: null, migration: null });

/** The phone's sync bookkeeping (what the server last had, what is waiting). The rides, trips and to-dos themselves stay in their own stores. */
export const useSync = create<SyncStoreState>()(
  // `bigStorage`: encrypted sync's baseline has a row for every synced item, which outgrows one Android storage row.
  persist(() => clean(newDeviceId()), { name: 'myto-sync', storage: bigStorage, version: 2, migrate: upgradeSyncStore }),
);

let generation = 0;
/** Changes when the sync state is replaced; a round that started before then must write nothing more. */
export const syncGeneration = () => generation;
export const abortSync = () => { generation += 1; };
/** Back to a clean, switched-off state; the device id stays so the server still knows this phone. */
export const resetSync = () => { abortSync(); useSync.setState(clean(useSync.getState().deviceId)); };
export const waitingCount = (s: SyncStoreState) => (s.v2 ? Object.keys(s.v2.dirty).length : Object.keys(s.dirty).length + s.tracksPending.length);
