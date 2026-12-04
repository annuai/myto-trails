// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createHandoffStore, HANDOFF_TTL_MS, type HandoffBackend } from "./handoff-store";
import { memoryHandoffBackend } from "./handoff-test-backend";

const file = { id: "a", name: "ride.gpx", gpx: "<gpx/>" };

describe("handoff store", () => {
  it("keeps a file across a new store (a reload) and forgets it when deleted", async () => {
    const { backend } = memoryHandoffBackend();
    expect(await createHandoffStore(backend).put(file)).toBe(true);
    const later = createHandoffStore(backend);
    expect(await later.get("a")).toEqual(file);
    await later.delete("a");
    expect(await later.get("a")).toBeNull();
  });

  it("expires after 24 hours and purges only what has expired", async () => {
    const { backend, records } = memoryHandoffBackend();
    let now = 0;
    const store = createHandoffStore(backend, () => now);
    await store.put(file);
    now = HANDOFF_TTL_MS;
    await store.put({ ...file, id: "b" });
    expect(await store.get("a")).toEqual(file);
    now += 1;
    expect(await store.get("a")).toBeNull();
    await store.purgeExpired();
    expect([...records.keys()]).toEqual(["b"]);
  });

  it("fails quietly without storage", async () => {
    const broken = () => Promise.reject(new Error("no storage"));
    const store = createHandoffStore({ get: broken, set: broken, remove: broken, all: broken } as HandoffBackend);
    expect(await store.put(file)).toBe(false);
    expect(await store.get("a")).toBeNull();
    await expect(store.purgeExpired()).resolves.toBeUndefined();
    await expect(store.delete("a")).resolves.toBeUndefined();
  });

  it("behaves the same with no IndexedDB at all", async () => {
    expect(await createHandoffStore().put(file)).toBe(false);
  });
});
