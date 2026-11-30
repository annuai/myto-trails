import { ApiFailure } from '@/api/client';
import { eraseCloudCopy, syncApi } from '@/api/sync';
import { syncV2Api } from '@/api/syncV2';
import { deriveSyncKeys, type UnlockedKey } from '@/lib/syncCrypto';
import type { Hydratable } from '@/lib/whenHydrated';
import { useAuth } from '@/store/auth';
import { abortSync, resetSync, syncGeneration, useSync } from '@/store/sync';
import { syncAdapters } from './adapters';
import type { Binding } from './binding';
import { beginMigration, joinV2, runMigration, type SyncStoreState } from './migrateLegacy';
import { runSync } from './runSync';
import { runSyncV2 } from './runSyncV2';
import { scan } from './syncCore';
import { initialV2, scanV2 } from './syncCoreV2';
import { useRides } from '@/store/rides';
import { useTodos } from '@/store/todos';
import { useTrips } from '@/store/trips';

/** Every store sync reads. Until they have all been read from the phone, an empty one is not the real one, so nothing is compared or sent. */
export const syncStores = [useSync, useRides, useTodos, useTrips, useAuth] as const;
const loaded = () => syncStores.every((s) => s.persist.hasHydrated());

/** What encrypted sync needs from the rest of the app. */
export type SyncV2Setup = {
  bindings: Binding[];
  /** Every store the bindings and `readKey` read. */
  stores: readonly Hydratable[];
  /** The signed-in rider's unlocked data key; null when locked, signed out or unreadable. */
  readKey(): Promise<UnlockedKey | null>;
  /** Starts the photo and voice note queue (`media/`) after a round. Not awaited: files must not hold records up. */
  media?(): void;
};
let setup: SyncV2Setup | null = null;
/** Without this, a rider on encrypted sync does not sync at all (and nothing is changed). */
export const registerSyncV2 = (s: SyncV2Setup | null) => { setup = s; };
const readySetup = () => (setup && setup.stores.every((s) => s.persist.hasHydrated()) ? setup : null);

let running = false;
class SyncAborted extends Error {}

/** The words for a failed round: what the rider can do about it, not a status code. */
export function syncErrorText(e: unknown): { text: string; blocked: 'scope' | null } {
  if (e instanceof ApiFailure) {
    if (e.status === 403 && e.code === 'insufficient_scope') return { text: 'Sign out and sign in again to turn on sync.', blocked: 'scope' };
    if (e.status === 401) return { text: 'You have been signed out. Sign in to keep syncing.', blocked: null };
    if (e.status === 0) return { text: 'No signal. Sync will try again.', blocked: null };
    // Plaintext sync after another phone turned on encryption. The server's words ask for an update, which this app already is.
    if (e.status === 409 && e.code === 'upgrade_required') return { text: 'Your cloud copy is now encrypted. Unlock sync on this phone to keep it in step.', blocked: null };
    return { text: e.message, blocked: null };
  }
  return { text: e instanceof Error ? e.message : 'Sync failed.', blocked: null };
}

/** The store as one round sees it: after a reset, a sign-out or another sign-in, the round can neither read nor write. */
function roundStore(token: string) {
  const started = syncGeneration();
  const check = () => { if (syncGeneration() !== started || useAuth.getState().token !== token) throw new SyncAborted(); };
  return {
    get: (): SyncStoreState => { check(); return useSync.getState(); },
    set: (patch: Partial<SyncStoreState>) => { check(); useSync.setState(patch); },
  };
}

/** One sync round, then the files. */
export async function syncNow(): Promise<void> {
  if (await syncRecords()) setup?.media?.();
}

/**
 * One round of records. Does nothing when sync is off, nobody is signed in, or a round is already running. Never throws. True when an
 * encrypted round ran to its end.
 */
export async function syncRecords(): Promise<boolean> {
  const token = useAuth.getState().token;
  if (!token || running || !loaded() || !useSync.getState().enabled) return false;
  running = true;
  const store = roundStore(token);
  try {
    const s = store.get();
    if (s.v2 || s.migration) return await syncEncrypted(token, store);
    await runSync({ api: syncApi(token), adapters: syncAdapters, get: store.get, set: store.set, now: Date.now });
    return false;
  } catch (e) {
    if (e instanceof SyncAborted) return false;
    const { text, blocked } = syncErrorText(e);
    try { store.set({ lastError: text, ...(blocked ? { blocked } : {}) }); } catch { /* reset meanwhile */ }
    return false;
  } finally { running = false; }
}

async function syncEncrypted(token: string, store: ReturnType<typeof roundStore>): Promise<boolean> {
  const ready = readySetup();
  if (!ready) return false;
  const key = await ready.readKey();
  const { migration, v2 } = store.get();
  const want = migration ?? v2!;
  // Locked, or the key of another rider or cloud copy: nothing is read, compared or changed.
  if (!key || key.userId !== want.userId || key.keyId !== want.keyId) { store.set({ lastError: 'Unlock sync to keep your phones in step.' }); return false; }
  const keys = deriveSyncKeys(key);
  const api = syncV2Api(token);
  let notice: string | undefined;
  if (migration) await runMigration({ store, legacy: { api: syncApi(token), adapters: syncAdapters }, api, bindings: ready.bindings, keys, now: Date.now });
  else {
    ({ notice } = await runSyncV2({
      api, bindings: ready.bindings, keys, deviceId: store.get().deviceId, now: Date.now,
      get: () => { const state = store.get().v2; if (!state) throw new SyncAborted(); return state; },
      set: (state) => store.set({ v2: state }),
    }));
  }
  const { v2: after, migration: moving } = store.get();
  // The fields the screens already read.
  if (after) store.set({ lastSyncedAt: Date.now(), lastError: moving?.note ?? notice ?? null, blocked: after.blocked, skipped: after.skipped, held: after.held });
  // At `retire` every record is in step and only the old copy is waiting, possibly for good (a lost route): files must not wait with it.
  return !!after && (!moving || moving.step === 'retire');
}

/** Looks for local changes without going to the network, so "waiting to sync" is right straight after an edit. */
export function scanNow(): void {
  const s = useSync.getState();
  if (!s.enabled || !loaded()) return;
  if (s.v2) {
    const ready = readySetup();
    if (ready) useSync.setState({ v2: scanV2(s.v2, ready.bindings, Date.now()) });
  } else if (!s.migration) useSync.setState(scan(s, syncAdapters, Date.now()));
}

/** Turns sync on, clears any error and runs it once. */
export async function enableSync(): Promise<void> {
  useSync.setState({ enabled: true, lastError: null, blocked: null });
  await syncNow();
}

/**
 * Starts or resumes encrypted sync. Save the key on the phone first. Pass `keyring` when this phone made it (it is uploaded here, after
 * a last plaintext pull); leave it out when the key opened the keyring already on the server.
 */
export async function startSyncV2({ key, keyring }: { key: UnlockedKey; keyring?: Record<string, unknown> }): Promise<void> {
  const s = useSync.getState();
  const same = (x: { userId: string; keyId: string } | null) => x?.userId === key.userId && x.keyId === key.keyId;
  // Unlocking the same cloud copy again carries on where it was.
  if (same(s.migration) || same(s.v2)) useSync.setState({ enabled: true, lastError: null });
  else {
    abortSync();
    useSync.setState(keyring ? beginMigration(s, key, keyring) : joinV2(s, deriveSyncKeys(key)));
  }
  await syncNow();
}

/** Turns sync off. With `eraseCloud` the rider's copy on the server is deleted too; the phones keep their own data either way. */
export async function disableSync(opts: { eraseCloud: boolean }): Promise<void> {
  const token = useAuth.getState().token;
  if (opts.eraseCloud && token) await eraseCloudCopy(token);
  const { v2, migration } = useSync.getState();
  // A rider on encrypted sync stays on it: going back to plaintext would be refused. Turning it on again compares everything afresh,
  // so nothing deleted while it was off is deleted elsewhere.
  if (opts.eraseCloud || !v2) { resetSync(); return; }
  abortSync();
  useSync.setState({ enabled: false, lastError: null, blocked: null, v2: initialV2(v2.userId, v2.keyId), migration });
}
