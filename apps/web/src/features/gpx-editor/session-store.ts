// Keeps the work on this device (IndexedDB), so a refresh or an accidental close does not lose it. Nothing is sent anywhere.
// Every operation fails quietly: without storage (private windows, old browsers) the editor still works, it just forgets.

import type { Snapshot } from "./model/types";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SAVE_DELAY_MS = 400;

const DB = "mt-gpx-editor";
const STORE = "session";
const KEY = "current";

/** Where the one saved record lives. */
export type SessionBackend = { read(): Promise<unknown>; write(value: unknown): Promise<void>; remove(): Promise<void> };

/** The saved work: `save` is debounced, `flush` writes at once (the page is being hidden). */
export type SessionStore = {
  load(): Promise<Snapshot | null>;
  save(snapshot: Snapshot): void;
  flush(): Promise<void>;
  clear(): Promise<void>;
};

type Saved = { v: 1; savedAt: number; snapshot: Snapshot };

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    // Without this a blocked open never settles, and the editor would wait on "restoring" for ever.
    open.onblocked = () => reject(new Error("blocked"));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(STORE, mode);
        const request = work(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}

const indexedDbBackend: SessionBackend = {
  read: async () => (typeof indexedDB === "undefined" ? null : run("readonly", (s) => s.get(KEY))),
  write: async (value) => {
    if (typeof indexedDB !== "undefined") await run("readwrite", (s) => s.put(value, KEY));
  },
  remove: async () => {
    if (typeof indexedDB !== "undefined") await run("readwrite", (s) => s.delete(KEY));
  },
};

/** A record this version can open. Anything else (an older shape, a damaged entry) is dropped rather than crashing the editor. */
function usable(value: unknown): value is Saved {
  const saved = value as Partial<Saved> | null | undefined;
  return saved?.v === 1 && typeof saved.savedAt === "number" && (saved.snapshot?.source?.lat?.length ?? 0) >= 2 && Array.isArray(saved.snapshot?.edits?.places);
}

/** A session store over a backend (IndexedDB by default; tests pass their own). */
export function createSessionStore(backend: SessionBackend = indexedDbBackend, now: () => number = Date.now): SessionStore {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Snapshot | null = null;
  // One operation at a time, so a slow write can never land after a later clear and bring the route back.
  let queue: Promise<unknown> = Promise.resolve();
  const next = <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
    const result = queue.then(work).catch(() => fallback);
    queue = result;
    return result;
  };
  const cancel = () => {
    clearTimeout(timer);
    pending = null;
  };
  const flush = () => {
    const snapshot = pending;
    cancel();
    return snapshot ? next(() => backend.write({ v: 1, savedAt: now(), snapshot } satisfies Saved), undefined) : Promise.resolve();
  };
  return {
    load: () =>
      next<Snapshot | null>(async () => {
        const saved = await backend.read();
        if (!saved) return null;
        // A route says where someone was, so it is not kept on the device for ever.
        if (!usable(saved) || now() - saved.savedAt > SESSION_TTL_MS) {
          await backend.remove();
          return null;
        }
        return saved.snapshot;
      }, null),
    save(snapshot) {
      clearTimeout(timer);
      pending = snapshot;
      timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    flush,
    clear() {
      // The waiting save goes first, or it would write the route back just after it was cleared.
      cancel();
      return next(() => backend.remove(), undefined);
    },
  };
}

const store = createSessionStore();
/** The saved route on this device, or null (none, expired, or no storage). */
export const loadSession = store.load;
/** Saves the route 400 ms after the last change. */
export const saveSession = store.save;
/** Forgets the saved route. */
export const clearSession = store.clear;
/** The store the editor uses. */
export const sessionStore: SessionStore = store;
