// An in-memory stand-in for the handoff store's IndexedDB, for tests.

import type { HandoffBackend } from "./handoff-store";

export function memoryHandoffBackend() {
  const records = new Map<string, unknown>();
  const backend: HandoffBackend = {
    get: async (id) => records.get(id),
    set: async (record) => void records.set(record.id, record),
    remove: async (id) => void records.delete(id),
    all: async () => [...records.values()],
  };
  return { backend, records };
}
