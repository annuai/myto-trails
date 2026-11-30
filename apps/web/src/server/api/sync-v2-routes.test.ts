// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const sy = vi.hoisted(() => ({
  syncRecords: vi.fn(), getManifest: vi.fn(), getKeyring: vi.fn(), putKeyring: vi.fn(), prepareBlobs: vi.fn(), commitBlob: vi.fn(), blobDownload: vi.fn(),
  getUsageV2: vi.fn(), eraseSyncV2: vi.fn(), retireLegacy: vi.fn(), spend: vi.fn(),
}));
vi.mock("../sync/v2", () => ({ ...sy, SyncRateError: class extends Error {} }));

import { SyncRateError } from "../sync/v2";
import { ApiError, fail, matchRoute, type Ctx } from "./http";
import { buildOpenApi } from "./openapi";
import { routes } from "./routes";
import { syncV2Routes } from "./sync-v2-routes";

/** Answers only the hourly limit; the service is mocked, so no other SQL should run. */
let allowed = true;
const sql = async () => [{ ok: allowed }];
async function call(method: string, path: string, body?: unknown) {
  const u = new URL(path, "https://x.test");
  const m = matchRoute(syncV2Routes, method, u.pathname);
  if (m === null || m === "method") throw new Error(`no route for ${method} ${path}`);
  const ctx = { sql, storage: {}, url: u, params: m.params, auth: { userId: "u1", tokenId: "t1" }, userId: "u1", body: async () => body } as unknown as Ctx;
  const res = await m.route.handler(ctx).catch((e: unknown) => { if (e instanceof ApiError) return fail(e.status, e.code, e.message); throw e; });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}
beforeEach(() => { vi.clearAllMocks(); allowed = true; sy.spend.mockResolvedValue(true); });

const KEY = "ab".repeat(16), ID = "A".repeat(26);
const sync = { deviceId: "phone-aaaa", keyId: KEY, since: 0, push: [{ c: "todo", id: ID, v: 1, baseSeq: null, enc: "AAAA" }] };

describe("encrypted sync routes", () => {
  it("refuses bad bodies before any work", async () => {
    const bad: [string, string, unknown][] = [
      ["POST", "/sync/v2", { ...sync, keyId: "x" }], ["POST", "/sync/v2", { ...sync, push: [{ ...sync.push[0], c: "photo" }] }],
      ["PUT", "/sync/v2/keyring", { keyring: {}, ifVersion: 0 }], ["POST", "/sync/v2/blobs/prepare", { items: [{ id: ID, class: "x", bytes: 1 }] }],
      ["POST", "/sync/v2/blobs/commit", { id: ID, extra: 1 }], ["GET", "/sync/v2/manifest?after=-1", undefined],
    ];
    for (const [m, p, b] of bad) expect((await call(m, p, b)).status).toBe(400);
    for (const f of Object.values(sy)) expect(f).not.toHaveBeenCalled();
  });

  it("counts pushed changes against the daily writes, and answers 429 past either limit", async () => {
    allowed = false;
    expect((await call("POST", "/sync/v2", sync)).status).toBe(429);
    expect((await call("POST", "/sync/v2/blobs/prepare", { items: [] })).status).toBe(429);
    allowed = true;
    sy.spend.mockResolvedValueOnce(false);
    expect((await call("POST", "/sync/v2", sync)).body.error.code).toBe("rate_limited");
    expect(sy.spend).toHaveBeenCalledWith(sql, "sync2:writes:t1", 1, 5000, 86_400);
    expect(sy.syncRecords).not.toHaveBeenCalled();
    sy.prepareBlobs.mockRejectedValueOnce(new SyncRateError("full"));
    expect((await call("POST", "/sync/v2/blobs/prepare", { items: [] })).status).toBe(429);
  });

  it("passes the caller's own user id to the service and maps its refusals", async () => {
    sy.syncRecords.mockResolvedValueOnce({ ok: false, error: "key_changed" });
    expect(await call("POST", "/sync/v2", sync)).toMatchObject({ status: 409, body: { error: { code: "key_changed" } } });
    expect(sy.syncRecords.mock.calls[0]![1]).toBe("u1");
    sy.retireLegacy.mockResolvedValueOnce({ ok: false, reason: "not_migrated", missing: [{ what: "ride", legacy: 2, synced: 1 }], filesWaiting: 0 });
    expect(await call("POST", "/sync/v2/legacy/retire")).toMatchObject({ status: 409, body: { error: { code: "not_migrated", missing: [{ what: "ride", legacy: 2, synced: 1 }] } } });
    expect((await call("DELETE", "/sync/v2")).status).toBe(204);
    expect(sy.eraseSyncV2).toHaveBeenCalledWith(sql, expect.anything(), "u1");
  });

  it("needs the sync scope on every route and appears in the OpenAPI document", () => {
    for (const r of syncV2Routes) expect(r.access).toBe("sync");
    const paths = buildOpenApi(routes).paths as Record<string, Record<string, { responses: object }>>;
    expect(Object.keys(paths["/sync/v2"]!.post!.responses)).toContain("409");
    expect(Object.keys(paths["/sync/v2"]!.delete!.responses)).toContain("204");
    expect(paths["/sync/v2/legacy/retire"]).toBeDefined();
  });
});
