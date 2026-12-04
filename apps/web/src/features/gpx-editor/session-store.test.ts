import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rename } from "./model/edits";
import { snapshotOf } from "./model/fixtures";
import { createSessionStore, loadSession, SAVE_DELAY_MS, SESSION_TTL_MS, saveSession, clearSession } from "./session-store";

function memory() {
  const backend = {
    value: null as unknown,
    read: vi.fn(async () => backend.value),
    write: vi.fn(async (v: unknown) => void (backend.value = v)),
    remove: vi.fn(async () => void (backend.value = null)),
  };
  return backend;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("session store", () => {
  it("saves once, 400 ms after the last change", async () => {
    const backend = memory();
    const store = createSessionStore(backend);
    const first = snapshotOf();
    const second = rename(first, "Second");
    store.save(first);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    store.save(second);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    expect(backend.write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(backend.write).toHaveBeenCalledTimes(1);
    expect(await store.load()).toBe(second);
  });

  it("writes at once when flushed", async () => {
    const backend = memory();
    const store = createSessionStore(backend);
    store.save(snapshotOf());
    await store.flush();
    expect(backend.write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(backend.write).toHaveBeenCalledTimes(1);
  });

  it("does not bring a cleared route back with a waiting save", async () => {
    const backend = memory();
    const store = createSessionStore(backend);
    store.save(snapshotOf());
    await store.clear();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(backend.value).toBeNull();
    expect(backend.write).not.toHaveBeenCalled();
  });

  it("forgets a route after 7 days", async () => {
    const backend = memory();
    let time = 1000;
    const store = createSessionStore(backend, () => time);
    store.save(snapshotOf());
    await store.flush();
    time += SESSION_TTL_MS;
    expect(await store.load()).not.toBeNull();
    time += 1;
    expect(await store.load()).toBeNull();
    expect(backend.value).toBeNull();
  });

  it("drops a record it cannot read, and survives a failing backend", async () => {
    const backend = memory();
    backend.value = { v: 0 };
    expect(await createSessionStore(backend).load()).toBeNull();
    expect(backend.remove).toHaveBeenCalled();
    const broken = createSessionStore({ read: () => Promise.reject(new Error("x")), write: () => Promise.reject(new Error("x")), remove: () => Promise.reject(new Error("x")) });
    broken.save(snapshotOf());
    await expect(broken.flush()).resolves.toBeUndefined();
    await expect(broken.load()).resolves.toBeNull();
    await expect(broken.clear()).resolves.toBeUndefined();
  });

  it("does nothing where IndexedDB is missing", async () => {
    expect(typeof indexedDB).toBe("undefined");
    saveSession(snapshotOf());
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    await expect(loadSession()).resolves.toBeNull();
    await expect(clearSession()).resolves.toBeUndefined();
  });
});
