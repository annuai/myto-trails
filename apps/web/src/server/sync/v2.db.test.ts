// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SYNC_V2_LIMITS, parseSyncV2Request, specOf, type SyncV2Change, type SyncV2Item } from "@moto-trails/domain";
import { createMemorySyncServer } from "@moto-trails/domain/sync-memory-server";
import { deleteAccount } from "../account/delete";
import { createToken } from "../api/tokens";
import { dispatch, MAX_BODY_BYTES } from "../api/http";
import { routes } from "../api/routes";
import { purgeRetention } from "../retention/purge";
import { MemoryStorageProvider } from "../storage/memory-provider";
import { asAnon, createTestDatabase } from "../testing/db";
import { makeUser } from "../testing/submission-fixture";
import { LegacyFrozenError } from "./legacy-freeze";
import { eraseSyncData, getTrack, getUsage, pullChanges, pushChanges, putTrack } from "./sync";
import {
  ACCOUNT_CEILINGS, SyncRateError, blobDownload, commitBlob, eraseSyncV2, getKeyring, getManifest, getUsageV2, prepareBlobs, putKeyring, restoreDeleted, retireLegacy, syncRecords,
} from "./v2";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => { db = await createTestDatabase(); });
afterAll(async () => { await db.drop(); });

const KEY = "ab".repeat(16), OTHER_KEY = "cd".repeat(16), A = "phone-aaaa", B = "phone-bbbb", DAY = 86_400_000, MB = 1024 * 1024;
const oid = (n: number | string) => String(n).padStart(26, "A");
const put = (n: number | string, o: Record<string, unknown> = {}) => ({ c: "todo", id: oid(n), v: 1, baseSeq: null, enc: "AAAA", ...o });
const del = (n: number | string, baseSeq: number | null, c = "todo") => ({ c, id: oid(n), v: 1, baseSeq, deleted: true });

const request = (deviceId: string, o: Record<string, unknown> = {}) => {
  const p = parseSyncV2Request({ deviceId, keyId: KEY, since: 0, push: [], ...o });
  if (!p.ok) throw new Error(p.error);
  return p.value;
};
async function call(userId: string, deviceId: string, o: Record<string, unknown> = {}) {
  const r = await syncRecords(db.sql, userId, request(deviceId, o));
  if (!r.ok) throw new Error(r.error);
  return r.response;
}
async function rider(keyring = true) {
  const u = await makeUser(db.sql);
  if (keyring) expect(await putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 })).toEqual({ ok: true, version: 1 });
  return u;
}
const keys = async (u: string) => (await db.sql<{ object_key: string }[]>`select object_key from sync_blob where user_id = ${u} order by blob_id`).map((r) => r.object_key);
const exists = async (storage: MemoryStorageProvider, key: string) => (await storage.head("originals", key)) !== null;
/** Reserves, uploads and commits one file, as a phone does. Returns its object key. */
async function upload(storage: MemoryStorageProvider, userId: string, id: string, bytes = 3, cls: "track" | "media" = "track") {
  const [r] = await prepareBlobs(db.sql, storage, { userId, tokenId: userId, items: [{ id, class: cls, bytes }] });
  expect(r!.status).toBe("upload");
  const [row] = await db.sql<{ object_key: string }[]>`select object_key from sync_blob where user_id = ${userId} and blob_id = ${id}`;
  await storage.put("originals", row!.object_key, new Uint8Array(bytes), "application/octet-stream");
  expect(await commitBlob(db.sql, storage, userId, id)).toBe("ok");
  return row!.object_key;
}
/** Makes everything of one rider's cloud copy older, so a purge at the real time sees it as that old. */
async function age(userId: string, ms: number) {
  const by = `${ms} milliseconds`;
  await db.sql`update sync_item set deleted_at = deleted_at - ${by}::interval where user_id = ${userId}`;
  await db.sql`update sync_blob set created_at = created_at - ${by}::interval where user_id = ${userId}`;
}
const purge = async (storage: MemoryStorageProvider, at = new Date(Date.now() + 1000)) => {
  const r = await purgeRetention(db.sql, storage, at);
  expect(r.failed).toEqual([]);
  return r;
};

describe("behaves like the memory server", () => {
  // The same random calls go to both; every answer must be the same.
  it.each([1, 2, 3, 4, 5, 6])("seed %i", async (seed) => {
    let s = seed * 7919;
    const int = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
    const pick = <T,>(list: readonly T[]) => list[int(list.length)]!;
    let clock = Date.now();
    const memory = createMemorySyncServer({ now: () => clock });
    const u = await makeUser(db.sql);
    const storage = new MemoryStorageProvider();
    const seqs: (number | null)[] = [null];

    for (let step = 0; step < 140; step++) {
      const what = int(20);
      if (what === 0 || step === 0) {
        const body = { keyId: pick([KEY, KEY, KEY, OTHER_KEY]), keyring: { keyId: "" }, ifVersion: pick([0, 0, memory.getKeyring()?.version ?? 0]) };
        body.keyring.keyId = body.keyId;
        const m = memory.putKeyring({ keyring: body.keyring, ifVersion: body.ifVersion });
        expect(await putKeyring(db.sql, u, body)).toEqual(m);
        expect(await getKeyring(db.sql, u)).toEqual(memory.getKeyring());
      } else if (what === 1 && int(4) === 0) {
        memory.erase();
        await eraseSyncV2(db.sql, storage, u);
      } else if (what === 2) {
        const ms = pick([DAY * 2, DAY * 31]);
        clock += ms;
        await age(u, ms);
        memory.purge();
        await purge(storage);
      } else if (what === 3) {
        const after = int(30), limit = 1 + int(4);
        expect(await getManifest(db.sql, u, after, limit)).toEqual(memory.manifest(after, limit));
      } else if (what <= 6) {
        const items = [{ id: oid(`F${int(6)}`), class: pick(["track", "media"] as const), bytes: pick([1, 3, 8 * MB, SYNC_V2_LIMITS.maxBlobBytes + 1]) }];
        const m = memory.prepareBlobs({ items });
        if (!m.ok) throw new Error("bad prepare");
        const r = await prepareBlobs(db.sql, storage, { userId: u, tokenId: `${u}-${step}`, items });
        expect(r.map((x) => [x.id, x.status])).toEqual(m.items.map((x) => [x.id, x.status]));
        if (m.items[0]!.status === "upload" && int(3) > 0) {
          const id = items[0]!.id;
          const [row] = await db.sql<{ object_key: string }[]>`select object_key from sync_blob where user_id = ${u} and blob_id = ${id}`;
          // The size is what counts; the bytes themselves are not kept in the test.
          const small = items[0]!.bytes < MB;
          if (small) {
            await storage.put("originals", row!.object_key, new Uint8Array(items[0]!.bytes), "application/octet-stream");
            memory.uploadBlob(id, new Uint8Array(items[0]!.bytes));
          }
          expect(await commitBlob(db.sql, storage, u, id)).toBe(memory.commitBlob(id));
        }
        expect(await getUsageV2(db.sql, u)).toEqual(memory.usage());
      } else {
        const push = [...new Map(Array.from({ length: int(5) }, () => {
          const c = pick(["todo", "ride", "licence", "trip"] as const);
          const n = int(4);
          const head = { c, id: oid(n), v: pick([1, 1, 1, 2]), baseSeq: int(2) ? pick(seqs) || null : (memory.items().find((r) => r.c === c && r.id === oid(n))?.seq ?? null) };
          const change = int(4) === 0 ? { ...head, deleted: true } : {
            ...head, enc: pick(["AAAA", "BBBB", "CCCC", "DDDD", "EEEE", "A".repeat(SYNC_V2_LIMITS.maxEncChars), "A".repeat(SYNC_V2_LIMITS.maxEncChars + 4)]),
            blobs: pick<string[]>([[], [], [oid(`F${int(6)}`)], [oid("F1"), oid("F2")]]),
          };
          return [`${c}:${n}`, change] as const;
        })).values()];
        const body = { deviceId: pick([A, B, "phone-cccc"]), keyId: pick([KEY, KEY, KEY, KEY, OTHER_KEY]), since: int(3) === 0 ? 0 : (pick(seqs) ?? 0), full: int(5) === 0, limit: 1 + int(40), push };
        const parsed = parseSyncV2Request(body);
        if (!parsed.ok) throw new Error(parsed.error);
        const m = memory.sync(body);
        const r = await syncRecords(db.sql, u, parsed.value);
        if (!m.ok) { expect(r).toEqual({ ok: false, error: m.error }); continue; }
        expect(r).toEqual({ ok: true, response: m.response });
        for (const x of m.response.results) if (x.status === "accepted") seqs.push(x.seq);
        seqs.push(m.response.cursor);
      }
    }
    expect(await getManifest(db.sql, u, 0)).toEqual(memory.manifest());
    expect(await getUsageV2(db.sql, u)).toEqual(memory.usage());
  }, 120_000);

  it("limits a pull page by size as well as count", async () => {
    const u = await rider();
    const enc = "A".repeat(SYNC_V2_LIMITS.maxEncChars);
    const fit = Math.floor(SYNC_V2_LIMITS.maxPullChars / enc.length);
    for (let i = 0; i < fit + 3; i++) await call(u, A, { push: [put(i, { enc })] });
    const page = await call(u, B);
    expect([page.changes.length, page.more, page.cursor]).toEqual([fit, true, page.changes.at(-1)!.seq]);
    expect((await call(u, B, { since: page.cursor, full: true })).changes).toHaveLength(3);
  });
});

describe("order under concurrency", () => {
  it("numbers concurrent pushes without gaps, and a phone pulling meanwhile misses nothing", async () => {
    const u = await rider();
    const seen = new Map<string, number>();
    let done = false;
    const reader = (async () => {
      let since = 0, last = false;
      while (!last) {
        last = done; // one more round after the writers finish
        let more = true;
        while (more) {
          const r = await call(u, B, { since, limit: 7 });
          for (const c of r.changes) { expect(c.seq).toBeGreaterThan(since); seen.set(c.id, c.seq); }
          expect(r.cursor).toBeGreaterThanOrEqual(since);
          since = r.cursor;
          more = r.more;
        }
      }
    })();
    const writes = await Promise.all(Array.from({ length: 30 }, (_, i) => call(u, A, { since: 0, push: Array.from({ length: 4 }, (_, j) => put(i * 4 + j)) })));
    done = true;
    await reader;
    const seqs = writes.flatMap((r) => r.results.map((x) => (x.status === "accepted" ? x.seq : 0))).sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 120 }, (_, i) => i + 1));
    expect(seen.size).toBe(120);
  });

  it("lets one of two concurrent creates of a record through and answers the other with a conflict", async () => {
    const u = await rider();
    const r = await Promise.all([A, B].map((d) => call(u, d, { push: [put(1)] })));
    expect(r.map((x) => x.results[0]!.status).sort()).toEqual(["accepted", "conflict"]);
  });

  it("holds a record quota against concurrent pushes", async () => {
    const u = await rider();
    const quota = specOf("contact").quota;
    const r = await Promise.all(Array.from({ length: quota + 10 }, (_, i) => call(u, A, { push: [put(i, { c: "contact" })] })));
    expect(r.filter((x) => x.results[0]!.status === "accepted")).toHaveLength(quota);
    expect(r.filter((x) => x.results[0]!.status === "quota")).toHaveLength(10);
    expect((await getUsageV2(db.sql, u)).counts.contact).toBe(quota);
  });

  it("holds the file quota against concurrent prepares", async () => {
    const u = await rider(); const storage = new MemoryStorageProvider();
    const r = await Promise.all(Array.from({ length: 20 }, (_, i) => prepareBlobs(db.sql, storage, { userId: u, tokenId: u, items: [{ id: oid(i), class: "media", bytes: 8 * MB }] })));
    expect(r.filter((x) => x[0]!.status === "upload")).toHaveLength(12);
    expect(r.filter((x) => x[0]!.status === "over_quota")).toHaveLength(8);
    expect((await getUsageV2(db.sql, u)).bytes.media).toBe(96 * MB);
  });
});

describe("ceilings", () => {
  it("stops new records and growth at the account's ceilings, and always takes a delete", async () => {
    const u = await rider();
    const was = { ...ACCOUNT_CEILINGS };
    try {
      Object.assign(ACCOUNT_CEILINGS, { records: 2, encBytes: 12, files: 1 });
      const r = await call(u, A, { push: [put(1), put(2), put(3)] });
      expect(r.results.map((x) => x.status)).toEqual(["accepted", "accepted", "quota"]);
      expect((await call(u, A, { push: [put(1, { baseSeq: 1, enc: "A".repeat(12) })] })).results[0]!.status).toBe("quota");
      expect((await call(u, A, { push: [del(1, 1), del(9, null)] })).results.map((x) => x.status)).toEqual(["accepted", "quota"]);
      const storage = new MemoryStorageProvider();
      const files = await prepareBlobs(db.sql, storage, { userId: u, tokenId: u, items: [1, 2].map((i) => ({ id: oid(i), class: "track" as const, bytes: 1 })) });
      expect(files.map((x) => x.status)).toEqual(["upload", "over_quota"]);
    } finally { Object.assign(ACCOUNT_CEILINGS, was); }
  });

  it("limits new file bytes per token per day, reserving nothing when refused", async () => {
    const u = await rider(); const storage = new MemoryStorageProvider();
    const batch = (from: number) => prepareBlobs(db.sql, storage, { userId: u, tokenId: "t1", items: Array.from({ length: 12 }, (_, i) => ({ id: oid(from + i), class: "media" as const, bytes: 8 * MB })) });
    await batch(0);
    await batch(0); // the same reservations again cost nothing
    await eraseSyncV2(db.sql, storage, u);
    await batch(100);
    await eraseSyncV2(db.sql, storage, u);
    await expect(batch(200)).rejects.toThrow(SyncRateError);
    expect((await getUsageV2(db.sql, u)).bytes.media).toBe(0);
  });
});

describe("files", () => {
  it("is only ready once storage holds the reserved size, and never reaches another rider", async () => {
    const u = await rider(), other = await rider(); const storage = new MemoryStorageProvider();
    const id = oid("F");
    await prepareBlobs(db.sql, storage, { userId: u, tokenId: u, items: [{ id, class: "track", bytes: 3 }] });
    const [key] = await keys(u);
    expect(key).toMatch(new RegExp(`^sync/${u}/[0-9a-f-]{36}\\.bin$`));
    expect(await commitBlob(db.sql, storage, u, id)).toBe("missing");
    await storage.put("originals", key!, new Uint8Array(2), "application/octet-stream");
    expect(await commitBlob(db.sql, storage, u, id)).toBe("missing");
    expect(await blobDownload(db.sql, storage, u, id)).toBeNull();
    await storage.put("originals", key!, new Uint8Array(3), "application/octet-stream");
    expect(await commitBlob(db.sql, storage, other, id)).toBe("missing");
    expect(await commitBlob(db.sql, storage, u, id)).toBe("ok");
    expect(await blobDownload(db.sql, storage, u, id)).toMatchObject({ bytes: 3, url: expect.stringContaining(key!) });
    expect(await blobDownload(db.sql, storage, other, id)).toBeNull();
    // The same id for another rider is another object.
    await upload(storage, other, id);
    expect((await keys(other))[0]).not.toBe(key);
  });

  it("moves to a new object when the size changes, and removes the old one even if uploaded late", async () => {
    const u = await rider(); const storage = new MemoryStorageProvider(); const id = oid("F");
    const prepare = (bytes: number) => prepareBlobs(db.sql, storage, { userId: u, tokenId: u, items: [{ id, class: "track", bytes }] });
    await prepare(1000);
    const [first] = await keys(u);
    await prepare(1000);
    expect(await keys(u)).toEqual([first]);
    await prepare(1);
    expect((await keys(u))[0]).not.toBe(first);
    await storage.put("originals", first!, new Uint8Array(1000), "application/octet-stream"); // the old address was still open
    await purge(storage, new Date(Date.now() + 2 * 3_600_000));
    expect(await exists(storage, first!)).toBe(false);
  });
});

describe("tombstones, purge and restore", () => {
  it("raises purged_seq, drops unreferenced files, and retries a removal that failed", async () => {
    const u = await rider(); const storage = new MemoryStorageProvider();
    const kept = await upload(storage, u, oid("K")), held = await upload(storage, u, oid("H")), orphan = await upload(storage, u, oid("O"));
    await call(u, A, { push: [put(1, { c: "ride", blobs: [oid("K")] }), put(2, { c: "ride", blobs: [oid("H")] })] });
    await call(u, A, { push: [del(2, 2, "ride")] });
    await age(u, 2 * DAY);
    const real = storage.remove.bind(storage);
    storage.remove = async () => { throw new Error("storage down"); };
    await purge(storage);
    expect(await db.sql`select 1 from sync_trash where object_key = ${orphan}`).toHaveLength(1);
    storage.remove = real;
    await purge(storage);
    expect([await exists(storage, kept), await exists(storage, held), await exists(storage, orphan)]).toEqual([true, true, false]);
    await age(u, 29 * DAY);
    await purge(storage);
    expect([await exists(storage, kept), await exists(storage, held)]).toEqual([true, false]);
    expect(await call(u, B, { since: 1, push: [put(9)] })).toMatchObject({ resync: true, results: [] });
    expect((await call(u, B)).resync).toBe(false);
  });

  it("changes nothing in a dry run", async () => {
    const u = await rider(); const storage = new MemoryStorageProvider();
    const key = await upload(storage, u, oid("O"));
    await call(u, A, { push: [put(1)] });
    await call(u, A, { push: [del(1, 1)] });
    await age(u, 40 * DAY);
    const r = await purgeRetention(db.sql, storage, new Date(), { dryRun: true });
    expect(r.failed).toEqual([]);
    expect(r.purged.syncV2Tombstones).toBeGreaterThanOrEqual(1);
    expect(await db.sql`select 1 from sync_item where user_id = ${u}`).toHaveLength(1);
    expect(await exists(storage, key)).toBe(true);
  });

  it("restores a delete with a new seq, for this rider only", async () => {
    const u = await rider(), other = await rider();
    for (const x of [u, other]) {
      await call(x, A, { push: [put(1), put(2, { c: "ride" })] });
      await call(x, A, { push: [del(1, 1), del(2, 2, "ride"), del(3, null)] });
    }
    const since = new Date(Date.now() - DAY);
    expect(await restoreDeleted(db.sql, { userId: u, since, apply: false })).toHaveLength(2);
    expect(await restoreDeleted(db.sql, { userId: u, since, collection: "ride", apply: true })).toMatchObject([{ c: "ride", id: oid(2) }]);
    // The phone that deleted it pulls it back, since the restore is not its own write.
    expect((await call(u, A, { since: 5 })).changes).toEqual([expect.objectContaining({ c: "ride", seq: 6, deleted: false, enc: "AAAA", device: "restore-script" })]);
    expect((await getUsageV2(db.sql, other)).counts).toEqual({});
  });
});

describe("one rider never reaches another", () => {
  it("keeps records, keyrings, manifests, usage and erase apart", async () => {
    const u = await rider(), other = await rider(); const storage = new MemoryStorageProvider();
    const key = await upload(storage, u, oid("F"));
    await call(u, A, { push: [put(1, { c: "ride", blobs: [oid("F")] })] });
    expect((await call(other, B)).changes).toEqual([]);
    expect((await call(other, B, { push: [put(1, { c: "ride", baseSeq: 1, enc: "BBBB" })] })).results[0]!.status).toBe("accepted"); // its own new record
    expect((await call(u, B)).changes[0]).toMatchObject({ enc: "AAAA" });
    expect((await getManifest(db.sql, other, 0)).items).toHaveLength(1);
    await eraseSyncV2(db.sql, storage, other);
    expect((await getUsageV2(db.sql, u)).counts.ride).toBe(1);
    expect(await exists(storage, key)).toBe(true);
    expect(await getKeyring(db.sql, u)).not.toBeNull();
  });

  it("closes the new tables to the public roles", async () => {
    for (const t of ["sync_account", "sync_item", "sync_blob", "sync_trash"]) {
      await expect(asAnon(db.sql, (tx) => tx`select * from ${tx(t)} limit 1`)).rejects.toThrow(/permission denied/);
    }
    const rls = await db.sql`select relname from pg_class where relname in ('sync_account', 'sync_item', 'sync_blob', 'sync_trash') and relrowsecurity`;
    expect(rls).toHaveLength(4);
  });
});

const rideChange = (id: string) => ({ kind: "ride" as const, id, data: { name: "Ghat run" }, updatedAt: new Date(), baseUpdatedAt: null, deleted: false });
const todoChange = (id: string) => ({ ...rideChange(id), kind: "todo" as const });
const legacyPull = (userId: string, since: Date | null = null) => pullChanges(db.sql, { userId, deviceId: B, since, kinds: ["ride", "trip", "todo", "moment"], limit: 200 });

describe("moving off plaintext sync", () => {
  it("freezes plaintext once there is a keyring: pushes refused, pulls empty, nothing ever a delete", async () => {
    const u = await rider(false); const storage = new MemoryStorageProvider();
    await pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r1")] });
    await putTrack(db.sql, storage, { userId: u, rideId: "r1", bytes: new Uint8Array([1]) });
    expect((await legacyPull(u)).changes).toHaveLength(1);
    await putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 });
    await expect(pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r2")] })).rejects.toThrow(LegacyFrozenError);
    await expect(putTrack(db.sql, storage, { userId: u, rideId: "r1", bytes: new Uint8Array([2]) })).rejects.toThrow(LegacyFrozenError);
    const since = new Date("2026-01-01T00:00:00Z");
    expect(await legacyPull(u, since)).toEqual({ changes: [], cursor: since.toISOString(), more: false });
    expect(await getTrack(db.sql, storage, { userId: u, rideId: "r1" })).not.toBeNull(); // still readable until retired
    await eraseSyncData(db.sql, storage, u); // an old app may still delete its plaintext copy
    expect(await db.sql`select 1 from sync_record where user_id = ${u}`).toHaveLength(0);
    expect(await getKeyring(db.sql, u)).not.toBeNull();
  });

  // Erasing used to lift the freeze, so a phone still on an old app wrote the rider's things in plaintext again.
  it("keeps plaintext frozen after the cloud copy is erased, and lets the rider set up again", async () => {
    const u = await rider(false); const storage = new MemoryStorageProvider();
    await pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r1")] });
    await putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 });
    await eraseSyncV2(db.sql, storage, u);
    await expect(pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r2")] })).rejects.toThrow(LegacyFrozenError);
    await expect(putTrack(db.sql, storage, { userId: u, rideId: "r1", bytes: new Uint8Array([2]) })).rejects.toThrow(LegacyFrozenError);
    expect((await legacyPull(u)).changes).toEqual([]);
    await purge(storage, new Date(Date.now() + 40 * DAY));
    expect(await putKeyring(db.sql, u, { keyring: { keyId: OTHER_KEY }, keyId: OTHER_KEY, ifVersion: 0 })).toEqual({ ok: true, version: 1 });
    expect(await retireLegacy(db.sql, u)).toMatchObject({ ok: true });
  });

  it("keeps the deletes it counts until the plaintext is retired, however long that takes", async () => {
    const u = await rider(false); const storage = new MemoryStorageProvider();
    await pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r1"), todoChange("t1"), todoChange("t2")] });
    await putTrack(db.sql, storage, { userId: u, rideId: "r1", bytes: new Uint8Array([1]) });
    await putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 });
    // Deleted during the move: a ride and a to-do the new copy never held, and a to-do it held.
    await call(u, A, { push: [del(1, null, "ride"), del(2, null), put(3)] });
    await call(u, A, { push: [del(3, 3)] });
    await age(u, 40 * DAY);
    await purge(storage);
    expect(await db.sql`select 1 from sync_item where user_id = ${u}`).toHaveLength(3);
    expect(await retireLegacy(db.sql, u)).toMatchObject({ ok: true });
    await purge(storage);
    expect(await db.sql`select 1 from sync_item where user_id = ${u}`).toHaveLength(0);
  });

  it("lets the migrating phone read the frozen plaintext, until it is retired", async () => {
    const u = await rider(false); const storage = new MemoryStorageProvider();
    await pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r1"), todoChange("t1")] });
    const first = await legacyPull(u);
    // What another phone writes between the migrating phone's last pull and the keyring.
    await pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r2"), { ...todoChange("t1"), data: {}, deleted: true }] });
    await putTrack(db.sql, storage, { userId: u, rideId: "r2", bytes: new Uint8Array([7]) });
    await putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 });
    expect((await legacyPull(u, new Date(first.cursor))).changes).toEqual([]); // old apps still see nothing, and never a delete
    const read = () => pullChanges(db.sql, { userId: u, deviceId: `${B}.all`, since: null, kinds: ["ride", "trip", "todo", "moment"], limit: 200, frozenRead: true });
    expect((await read()).changes.map((c) => [c.id, c.deleted, c.hasTrack]).sort()).toEqual([["r1", false, false], ["r2", false, true], ["t1", true, false]]);
    expect(await getTrack(db.sql, storage, { userId: u, rideId: "r2" })).not.toBeNull();
    await db.sql`update sync_account set legacy_retired_at = now() where user_id = ${u}`;
    expect(await read()).toMatchObject({ changes: [], more: false });
  });

  it("retires only when everything is held, then purges the plaintext after the grace period", async () => {
    const u = await rider(false), bystander = await rider(false); const storage = new MemoryStorageProvider();
    for (const x of [u, bystander]) {
      await pushChanges(db.sql, storage, { userId: x, deviceId: A, changes: [rideChange("r1"), rideChange("r2"), todoChange("t1"), todoChange("t2")] });
      await putTrack(db.sql, storage, { userId: x, rideId: "r1", bytes: new Uint8Array([1]) });
    }
    const [{ track_key }] = await db.sql<{ track_key: string }[]>`select track_key from sync_record where user_id = ${u} and track_key is not null`;
    expect(await retireLegacy(db.sql, u)).toEqual({ ok: false, reason: "no_keyring" });
    await putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 });
    expect(await retireLegacy(db.sql, u)).toMatchObject({ ok: false, reason: "not_migrated", missing: expect.arrayContaining([{ what: "ride", legacy: 2, synced: 0 }, { what: "todo", legacy: 2, synced: 0 }]) });

    await call(u, A, { push: [put(1, { c: "ride", blobs: [oid("T")] }), put(2, { c: "ride" }), put(3)] });
    // One to-do short, and the track not yet stored.
    expect(await retireLegacy(db.sql, u)).toMatchObject({ missing: [{ what: "todo", legacy: 2, synced: 1 }, { what: "ride_track", legacy: 1, synced: 0 }], filesWaiting: 1 });
    await call(u, A, { push: [put(4)] });
    await prepareBlobs(db.sql, storage, { userId: u, tokenId: u, items: [{ id: oid("T"), class: "track", bytes: 3 }] });
    expect(await retireLegacy(db.sql, u)).toMatchObject({ ok: false, missing: [{ what: "ride_track" }], filesWaiting: 1 });
    await upload(storage, u, oid("T"));
    // Deleted since it was moved: still held, so it does not block.
    await call(u, A, { push: [del(4, 5)] });
    expect(await getUsage(db.sql, u)).toMatchObject({ rides: 2 });
    const done = await retireLegacy(db.sql, u);
    expect(done).toMatchObject({ ok: true });
    expect(await retireLegacy(db.sql, u)).toEqual(done);
    expect(await getTrack(db.sql, storage, { userId: u, rideId: "r1" })).toBeNull();
    expect(await getUsage(db.sql, u)).toMatchObject({ rides: 0, trackBytes: 0 });

    await purge(storage);
    expect(await db.sql`select 1 from sync_record where user_id = ${u}`).toHaveLength(4);
    await purge(storage, new Date(Date.now() + 8 * DAY));
    expect(await db.sql`select 1 from sync_record where user_id = ${u}`).toHaveLength(0);
    expect(await exists(storage, track_key)).toBe(false);
    expect(await db.sql`select 1 from sync_record where user_id = ${bystander}`).toHaveLength(4);
    await expect(pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r9")] })).rejects.toThrow(LegacyFrozenError);
  });

  it("never lets a plaintext push land after the keyring", async () => {
    const storage = new MemoryStorageProvider();
    for (let i = 0; i < 8; i++) {
      const u = await rider(false);
      let keyed = false;
      const [push] = await Promise.allSettled([
        pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: Array.from({ length: 20 }, (_, j) => todoChange(`t${j}`)) }),
        putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 }).then(() => { keyed = true; }),
      ]);
      expect(keyed).toBe(true);
      const [{ n }] = await db.sql<{ n: number }[]>`select count(*)::int as n from sync_record where user_id = ${u}`;
      // All or nothing: either the push finished first, or it was refused whole.
      expect(n).toBe(push.status === "fulfilled" ? 20 : 0);
      if (push.status === "rejected") expect(push.reason).toBeInstanceOf(LegacyFrozenError);
    }
  });
});

describe("erase and account deletion", () => {
  it("erases records, files, keyring and any plaintext, and keeps counting seq", async () => {
    const u = await rider(false); const storage = new MemoryStorageProvider();
    await pushChanges(db.sql, storage, { userId: u, deviceId: A, changes: [rideChange("r1")] });
    await putTrack(db.sql, storage, { userId: u, rideId: "r1", bytes: new Uint8Array([1]) });
    const [{ track_key }] = await db.sql<{ track_key: string }[]>`select track_key from sync_record where user_id = ${u}`;
    await putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 });
    const key = await upload(storage, u, oid("F"));
    await call(u, A, { push: [put(1)] });
    await eraseSyncV2(db.sql, storage, u);
    await eraseSyncV2(db.sql, storage, u);
    expect([await exists(storage, key), await exists(storage, track_key), await getKeyring(db.sql, u)]).toEqual([false, false, null]);
    expect(await db.sql`select 1 from sync_item where user_id = ${u} union all select 1 from sync_blob where user_id = ${u} union all select 1 from sync_record where user_id = ${u}`).toHaveLength(0);
    await putKeyring(db.sql, u, { keyring: { keyId: KEY }, keyId: KEY, ifVersion: 0 });
    expect((await call(u, A, { push: [put(2)] })).results[0]).toMatchObject({ seq: 2 });
  });

  it("removes everything with the account, and removes again a file uploaded through an address still open", async () => {
    const u = await rider(); const storage = new MemoryStorageProvider();
    const key = await upload(storage, u, oid("F"));
    await call(u, A, { push: [put(1)] });
    expect(await deleteAccount(db.sql, storage, u)).toEqual({ ok: true });
    expect(await exists(storage, key)).toBe(false);
    for (const t of ["sync_account", "sync_item", "sync_blob"]) expect(await db.sql`select 1 from ${db.sql(t)} where user_id = ${u}`).toHaveLength(0);
    await storage.put("originals", key, new Uint8Array(3), "application/octet-stream");
    await purge(storage, new Date(Date.now() + 2 * 3_600_000));
    expect(await exists(storage, key)).toBe(false);
    expect(await db.sql`select 1 from sync_trash where object_key = ${key}`).toHaveLength(0);
  });

  it("deletes an account while its phone is syncing, without a deadlock", async () => {
    const storage = new MemoryStorageProvider();
    for (let i = 0; i < 6; i++) {
      const u = await rider();
      const [, , gone] = await Promise.allSettled([
        syncRecords(db.sql, u, request(A, { push: Array.from({ length: 30 }, (_, j) => put(j)) })),
        putKeyring(db.sql, u, { keyring: { keyId: KEY, n: 1 }, keyId: KEY, ifVersion: 1 }),
        deleteAccount(db.sql, storage, u),
      ]);
      expect(gone).toEqual({ status: "fulfilled", value: { ok: true } });
    }
  });
});

describe("over HTTP", () => {
  async function api(userId: string) {
    const t = await createToken(db.sql, { userId, kind: "app_ios", label: "test", scopes: ["sync"] });
    if (!t.ok) throw new Error(t.reason);
    const storage = new MemoryStorageProvider();
    return async (method: string, path: string, body?: unknown, token: string | null = t.token) => {
      const req = new Request(`https://x.test/api/v1${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const res = await dispatch(req, routes, { sql: db.sql, storage, now: new Date(), siteUrl: "https://x.test" });
      return { status: res.status, body: res.status === 204 ? null : ((await res.json()) as Record<string, any>) }; // eslint-disable-line @typescript-eslint/no-explicit-any -- test reads arbitrary answers
    };
  }

  it("takes the largest record, keyring and file list inside the body cap", async () => {
    const u = await rider(false);
    const call_ = await api(u);
    const keyring = { keyId: KEY, pad: "x".repeat(SYNC_V2_LIMITS.maxKeyringBytes - 60) };
    expect(await call_("PUT", "/sync/v2/keyring", { keyring, ifVersion: 0 })).toEqual({ status: 200, body: { version: 1 } });
    expect((await call_("GET", "/sync/v2/keyring")).body).toEqual({ keyId: KEY, version: 1, keyring });
    const ids = Array.from({ length: SYNC_V2_LIMITS.maxPrepare }, (_, i) => ({ id: oid(i), class: "media", bytes: 100 }));
    expect((await call_("POST", "/sync/v2/blobs/prepare", { items: ids })).status).toBe(200);
    const body = { deviceId: "d".repeat(64), keyId: KEY, since: 0, full: true, limit: 200, push: [put(1, { c: "journal_entry", enc: "A".repeat(SYNC_V2_LIMITS.maxEncChars), blobs: [oid(1)] })] };
    expect(JSON.stringify(body).length).toBeLessThan(MAX_BODY_BYTES - 8 * 1024);
    const r = await call_("POST", "/sync/v2", body);
    expect(r.body!.results[0].status).toBe("accepted");
    expect((r.body!.changes as SyncV2Item[])).toHaveLength(1);
    const many = Array.from({ length: SYNC_V2_LIMITS.maxChanges }, (_, i) => ({ ...del(i + 10, 999_999_999), blobs: [] }));
    expect((await call_("POST", "/sync/v2", { ...body, push: many })).status).toBe(200);
  });

  it("needs a token, answers with the documented codes, and freezes the old endpoints", async () => {
    const u = await rider(false);
    const go = await api(u);
    for (const [m, p] of [["POST", "/sync/v2"], ["GET", "/sync/v2/keyring"], ["GET", "/sync/v2/usage"], ["DELETE", "/sync/v2"], ["GET", `/sync/v2/blobs/${oid(1)}`]]) expect((await go(m!, p!, undefined, null)).status).toBe(401);
    const sync = { deviceId: A, keyId: KEY, since: 0, push: [] };
    expect((await go("POST", "/sync/v2", sync)).body!.error.code).toBe("no_keyring");
    expect((await go("GET", "/sync/v2/keyring")).status).toBe(404);
    await go("PUT", "/sync/v2/keyring", { keyring: { keyId: KEY }, ifVersion: 0 });
    expect((await go("PUT", "/sync/v2/keyring", { keyring: { keyId: KEY }, ifVersion: 0 })).body!.error.code).toBe("version_conflict");
    expect((await go("POST", "/sync/v2", { ...sync, keyId: OTHER_KEY })).body!.error.code).toBe("key_changed");
    expect((await go("POST", "/sync/v2", { ...sync, since: -1 })).status).toBe(400);
    expect((await go("GET", "/sync/v2/manifest?after=1%20or%201=1")).status).toBe(400);
    expect((await go("GET", "/sync/v2/manifest")).body).toEqual({ items: [], next: null });
    expect((await go("GET", "/sync/v2/blobs/..%2Fx")).status).toBe(404);
    expect((await go("POST", "/sync/v2/blobs/commit", { id: oid(1) })).status).toBe(404);
    expect((await go("POST", "/sync/v2/blobs/commit", { id: "x" })).status).toBe(400);
    expect((await go("POST", "/sync/v2/legacy/retire")).status).toBe(200);
    const old = await go("POST", "/sync/push", { deviceId: A, changes: [{ kind: "todo", id: "t1", data: { text: "x" }, updatedAt: new Date().toISOString() }] });
    expect(old).toMatchObject({ status: 409, body: { error: { code: "upgrade_required", message: "Update Myto Moto to keep syncing." } } });
    expect((await go("GET", `/sync/pull?deviceId=${A}`)).body).toMatchObject({ changes: [], more: false });
    expect((await go("DELETE", "/sync/v2")).status).toBe(204);
  });

  it("limits sync calls per hour and writes per day for a token", async () => {
    const u = await rider();
    const go = await api(u);
    const sync = { deviceId: A, keyId: KEY, since: 0, push: [] };
    const [t] = await db.sql<{ id: string }[]>`select id from api_token where user_id = ${u}`;
    await db.sql`insert into rate_limit (key, window_start, count) values (${`sync2:writes:${t!.id}`}, date_trunc('day', now() at time zone 'utc') at time zone 'utc', ${SYNC_V2_LIMITS.rate.writesPerDay - 1})`;
    const two = { ...sync, push: [put(1), put(2)] as unknown as SyncV2Change[] };
    expect((await go("POST", "/sync/v2", two)).status).toBe(429);
    expect((await go("POST", "/sync/v2", { ...sync, push: [put(1)] })).status).toBe(200);
    let last = 200;
    for (let i = 0; i < SYNC_V2_LIMITS.rate.syncCallsPerHour && last === 200; i++) last = (await go("POST", "/sync/v2", sync)).status;
    expect(last).toBe(429);
  });
});
