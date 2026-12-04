// Keeps a file received from the GPX editor on this device (IndexedDB) for a day, so it survives signing in and a reload.

export const HANDOFF_TTL_MS = 24 * 60 * 60 * 1000;

const DB = "mt-handoff";
const STORE = "files";

export type HandoffFile = { id: string; name: string; gpx: string };
type Saved = HandoffFile & { savedAt: number };

/** Where the records live. */
export type HandoffBackend = { get(id: string): Promise<unknown>; set(record: Saved): Promise<void>; remove(id: string): Promise<void>; all(): Promise<unknown[]> };

export type HandoffStore = {
  /** False when the browser would not keep it (private windows, full storage). */
  put(file: HandoffFile): Promise<boolean>;
  get(id: string): Promise<HandoffFile | null>;
  delete(id: string): Promise<void>;
  purgeExpired(): Promise<void>;
};

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    // Also covers browsers without IndexedDB: the reference throws and the promise rejects.
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "id" });
    open.onerror = () => reject(open.error);
    // Without this a blocked open never settles, and the page would wait for ever.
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

const indexedDbBackend: HandoffBackend = {
  get: (id) => run("readonly", (s) => s.get(id)),
  set: async (record) => void (await run("readwrite", (s) => s.put(record))),
  remove: async (id) => void (await run("readwrite", (s) => s.delete(id))),
  all: () => run("readonly", (s) => s.getAll()),
};

/** A record this version can read, not yet expired. */
function fresh(value: unknown, now: number): value is Saved {
  const r = value as Partial<Saved> | null | undefined;
  return typeof r?.id === "string" && typeof r.name === "string" && typeof r.gpx === "string" && typeof r.savedAt === "number" && now - r.savedAt <= HANDOFF_TTL_MS;
}

/** A store over a backend (IndexedDB by default; tests pass their own). Storage failures never throw. */
export function createHandoffStore(backend: HandoffBackend = indexedDbBackend, now: () => number = Date.now): HandoffStore {
  return {
    put: ({ id, name, gpx }) => backend.set({ id, name, gpx, savedAt: now() }).then(() => true, () => false),
    async get(id) {
      const saved = await backend.get(id).catch(() => null);
      return fresh(saved, now()) ? { id: saved.id, name: saved.name, gpx: saved.gpx } : null;
    },
    delete: (id) => backend.remove(id).catch(() => {}),
    async purgeExpired() {
      // A route says where someone rode, so it does not stay on the device past its day.
      for (const record of await backend.all().catch(() => [])) {
        const id = (record as { id?: unknown } | null)?.id;
        if (typeof id === "string" && !fresh(record, now())) await backend.remove(id).catch(() => {});
      }
    },
  };
}

export const handoffStore = createHandoffStore();
export const putHandoff = handoffStore.put;
export const getHandoff = handoffStore.get;
export const deleteHandoff = handoffStore.delete;
export const purgeExpired = handoffStore.purgeExpired;
