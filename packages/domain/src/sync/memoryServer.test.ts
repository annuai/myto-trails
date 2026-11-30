import { describe, expect, it } from "vitest";
import { SYNC_V2_LIMITS } from "./limits";
import { createMemorySyncServer, type MemorySyncServer } from "./memoryServer";
import { stableStringify, type SyncSide } from "./merge";
import { resolveConflict, specOf, type SyncCollection } from "./registry";
import { rng } from "./testRandom";
import type { SyncV2Change, SyncV2Response } from "./v2";

const KEY = "ab".repeat(16), A = "phone-aaaa", B = "phone-bbbb", DAY = 86_400_000;
const id = (n: number | string) => String(n).padStart(26, "A");
const put = (n: number | string, o: Record<string, unknown> = {}) => ({ c: "todo", id: id(n), v: 1, baseSeq: null, enc: "AAAA", ...o });

function setup() {
  let clock = 1_000_000;
  const server = createMemorySyncServer({ now: () => clock });
  expect(server.putKeyring({ keyring: { keyId: KEY }, ifVersion: 0 })).toEqual({ ok: true, version: 1 });
  return { server, tick: (ms: number) => { clock += ms; } };
}
function call(s: MemorySyncServer, deviceId: string, o: { since?: number; push?: unknown[]; limit?: number; full?: boolean } = {}): SyncV2Response {
  const r = s.sync({ deviceId, keyId: KEY, since: 0, push: [], ...o });
  if (!r.ok) throw new Error(`${r.error}: ${r.message}`);
  return r.response;
}

describe("memory sync server", () => {
  it("numbers accepted changes and sends them to the other phone, not back to the sender", () => {
    const { server } = setup();
    const a = call(server, A, { push: [put(1), put(2)] });
    expect(a.results).toEqual([{ c: "todo", id: id(1), status: "accepted", seq: 1 }, { c: "todo", id: id(2), status: "accepted", seq: 2 }]);
    expect(call(server, B).changes).toEqual([{ c: "todo", id: id(1), seq: 1, v: 1, device: A, deleted: false, enc: "AAAA", blobs: [] }, expect.objectContaining({ seq: 2 })]);
    expect(call(server, A, { since: 1 })).toMatchObject({ changes: [], cursor: 2, more: false, resync: false });
  });

  it("answers the worst push inside a Vercel function's 4.5 MB", () => {
    const { server } = setup();
    const big = "A".repeat(SYNC_V2_LIMITS.maxEncChars);
    // Every change conflicts with a record of the largest size, beside a full page of other large records.
    const stored = Array.from({ length: SYNC_V2_LIMITS.maxChanges }, (_, i) => put(i, { c: "journal_entry", enc: big, blobs: [id("F")] }));
    for (const change of stored) call(server, A, { push: [change] });
    const answer = call(server, B, { limit: SYNC_V2_LIMITS.maxPull, push: stored.map((x) => ({ ...x, enc: "AAAA" })) });
    expect(answer.results.every((x) => x.status === "conflict")).toBe(true);
    expect(JSON.stringify(answer).length).toBeLessThan(4_500_000);
  });

  it("gives a full pull the phone's own records too, on every page", () => {
    const { server } = setup();
    call(server, A, { push: [put(1), put(2), put(3)] });
    const first = call(server, A, { limit: 2 });
    expect(first).toMatchObject({ more: true, cursor: 2 });
    expect(call(server, A, { since: first.cursor, full: true, limit: 2 })).toMatchObject({ changes: [{ seq: 3 }], more: false, cursor: 3 });
  });

  it("answers a conflict with the stored record", () => {
    const { server } = setup();
    call(server, A, { push: [put(1)] });
    const r = call(server, B, { push: [put(1, { enc: "BBBB" })] });
    expect(r.results).toEqual([{ c: "todo", id: id(1), status: "conflict", current: { c: "todo", id: id(1), seq: 1, v: 1, device: A, deleted: false, enc: "AAAA", blobs: [] } }]);
  });

  it("keeps a deleted record's files and sends a tombstone with no ciphertext", () => {
    const { server } = setup();
    call(server, A, { push: [put(1, { c: "ride", blobs: [id("T")] })] });
    call(server, A, { push: [{ c: "ride", id: id(1), v: 1, baseSeq: 1, deleted: true }] });
    expect(call(server, B).changes).toEqual([{ c: "ride", id: id(1), seq: 2, v: 1, device: A, deleted: true }]);
    expect(server.items()[0]).toMatchObject({ deleted: true, enc: "AAAA", blobs: [id("T")] });
  });

  it("tells an old app to update, and counts quota within one push", () => {
    const { server } = setup();
    call(server, A, { push: [put(1, { c: "trip", v: 2 })] });
    expect(call(server, B, { push: [put(1, { c: "trip" })] }).results[0]).toEqual({ c: "trip", id: id(1), status: "upgrade", currentV: 2 });
    const n = specOf("licence").quota;
    const r = call(server, A, { push: Array.from({ length: n + 1 }, (_, i) => put(i + 10, { c: "licence" })) });
    expect(r.results.map((x) => x.status)).toEqual([...Array(n).fill("accepted"), "quota"]);
  });

  it("refuses a call with the wrong key or with no cloud copy", () => {
    const { server } = setup();
    expect(server.sync({ deviceId: A, keyId: "cd".repeat(16), since: 0, push: [] })).toMatchObject({ ok: false, error: "key_changed" });
    expect(createMemorySyncServer().sync({ deviceId: A, keyId: KEY, since: 0, push: [] })).toMatchObject({ ok: false, error: "no_keyring" });
    expect(server.sync({})).toMatchObject({ ok: false, error: "invalid_request" });
  });

  it("changes the keyring only from the version it was read at, and never swaps the key", () => {
    const { server } = setup();
    expect(server.putKeyring({ keyring: { keyId: KEY, n: 2 }, ifVersion: 0 })).toMatchObject({ ok: false, error: "version_conflict" });
    expect(server.putKeyring({ keyring: { keyId: "cd".repeat(16) }, ifVersion: 1 })).toMatchObject({ ok: false, error: "key_changed" });
    expect(server.putKeyring({ keyring: { keyId: KEY, n: 2 }, ifVersion: 1 })).toEqual({ ok: true, version: 2 });
    expect(server.getKeyring()).toEqual({ keyId: KEY, version: 2, keyring: { keyId: KEY, n: 2 } });
  });

  it("limits a page by size as well as count", () => {
    const { server } = setup();
    const enc = "A".repeat(SYNC_V2_LIMITS.maxEncChars);
    const n = Math.floor(SYNC_V2_LIMITS.maxPullChars / enc.length) + 3;
    for (let i = 0; i < n; i++) call(server, A, { push: [put(i, { enc })] });
    const page = call(server, B);
    expect(page.more).toBe(true);
    expect(page.changes.length).toBe(Math.floor(SYNC_V2_LIMITS.maxPullChars / enc.length));
  });

  it("asks a phone that slept past the tombstones to resync, without applying its push", () => {
    const { server, tick } = setup();
    call(server, A, { push: [put(1), put(2)] });
    call(server, A, { push: [{ c: "todo", id: id(1), v: 1, baseSeq: 1, deleted: true }] });
    tick((SYNC_V2_LIMITS.tombstoneDays + 1) * DAY);
    server.purge();
    expect(call(server, B, { since: 2, push: [put(9)] })).toEqual({ results: [], changes: [], cursor: 2, more: false, resync: true });
    expect(server.items()).toHaveLength(1);
    expect(server.manifest()).toEqual({ items: [{ c: "todo", id: id(2), seq: 2 }], next: null });
    // The full pull that follows must not be asked to resync again, even on a page whose cursor is below the purge point.
    expect(call(server, B)).toMatchObject({ resync: false, cursor: 3 });
    expect(call(server, B, { since: 1, full: true })).toMatchObject({ resync: false });
  });

  it("pages the manifest", () => {
    const { server } = setup();
    call(server, A, { push: [put(1), put(2), put(3)] });
    expect(server.manifest(0, 2)).toMatchObject({ items: [{ seq: 1 }, { seq: 2 }], next: 2 });
    expect(server.manifest(2, 2)).toMatchObject({ items: [{ seq: 3 }], next: null });
  });

  it("prepares, uploads and commits files, once each", () => {
    const { server } = setup();
    const f = { id: id("F"), class: "media", bytes: 3 };
    expect(server.prepareBlobs({ items: [f] })).toMatchObject({ items: [{ id: f.id, status: "upload" }] });
    expect(server.commitBlob(f.id)).toBe("missing");
    expect(server.uploadBlob(f.id, new Uint8Array(2))).toBe("size_mismatch");
    expect(server.getBlob(f.id)).toBeNull();
    expect(server.uploadBlob(f.id, new Uint8Array([1, 2, 3]))).toBe("ok");
    expect(server.commitBlob(f.id)).toBe("ok");
    expect(server.getBlob(f.id)).toEqual(new Uint8Array([1, 2, 3]));
    expect(server.prepareBlobs({ items: [f] })).toMatchObject({ items: [{ status: "ready" }] });
    expect(server.usage().bytes).toEqual({ track: 0, media: 3 });
  });

  it("counts pending files toward each class quota", () => {
    const { server } = setup();
    const n = SYNC_V2_LIMITS.blobQuotaBytes.media / SYNC_V2_LIMITS.maxBlobBytes;
    const items = Array.from({ length: Math.floor(n) + 1 }, (_, i) => ({ id: id(i), class: "media", bytes: SYNC_V2_LIMITS.maxBlobBytes }));
    const r = server.prepareBlobs({ items });
    expect(r.ok === false ? r : r.items.at(-1)?.status).toBe("over_quota");
    expect(server.prepareBlobs({ items: [{ id: id("T"), class: "track", bytes: 5 }] })).toMatchObject({ items: [{ status: "upload" }] });
    expect(server.prepareBlobs({ items: [{ id: id("U"), class: "media", bytes: SYNC_V2_LIMITS.maxBlobBytes + 1 }] })).toMatchObject({ items: [{ status: "too_large" }] });
  });

  it("purges files nothing refers to, and keeps those a tombstone still holds", () => {
    const { server, tick } = setup();
    const kept = id("K"), orphan = id("O"), pending = id("P");
    server.prepareBlobs({ items: [kept, orphan, pending].map((i) => ({ id: i, class: "track", bytes: 1 })) });
    for (const i of [kept, orphan]) { server.uploadBlob(i, new Uint8Array(1)); server.commitBlob(i); }
    call(server, A, { push: [put(1, { c: "ride", blobs: [kept] })] });
    call(server, A, { push: [{ c: "ride", id: id(1), v: 1, baseSeq: 1, deleted: true }] });
    server.purge();
    expect(server.getBlob(orphan)).not.toBeNull(); // under a day old: its record may not have arrived yet
    tick(2 * DAY);
    server.purge();
    expect([server.getBlob(kept) !== null, server.getBlob(orphan), server.usage().bytes.track]).toEqual([true, null, 1]);
    tick(SYNC_V2_LIMITS.tombstoneDays * DAY);
    server.purge();
    expect(server.getBlob(kept)).toBeNull();
  });

  it("erases everything, and a new key then starts clean", () => {
    const { server } = setup();
    call(server, A, { push: [put(1)] });
    server.erase();
    expect([server.getKeyring(), server.items()]).toEqual([null, []]);
    expect(server.sync({ deviceId: A, keyId: KEY, since: 1, push: [] })).toMatchObject({ ok: false, error: "no_keyring" });
  });

  it("does not let a caller change stored data through a returned object", () => {
    const { server } = setup();
    call(server, A, { push: [put(1, { c: "ride", blobs: [id("T")] })] });
    const c = call(server, B).changes[0]!;
    if (!c.deleted) c.blobs.push("x");
    expect(server.items()[0]!.blobs).toEqual([id("T")]);
  });
});

// A minimal phone, only to prove the server's answers and the merge rules converge together. The real engine is the app's.
type Local = { c: SyncCollection; side: SyncSide; seq: number | null; dirty: boolean };
function phone(server: MemorySyncServer, device: string) {
  const rec = new Map<string, Local>();
  let since = 0;
  const enc = (s: SyncSide) => btoa(JSON.stringify({ u: s.updatedAt, d: s.data }));
  const dec = (i: { v: number; device: string; deleted: boolean; enc?: string }): SyncSide => {
    if (i.deleted) return { v: i.v, updatedAt: 0, deviceId: i.device, data: null };
    const p = JSON.parse(atob(i.enc!)) as { u: number; d: Record<string, unknown> };
    return { v: i.v, updatedAt: p.u, deviceId: i.device, data: p.d };
  };
  const settle = (key: string, mine: Local, remote: SyncSide, seq: number) => {
    const [c, rid] = key.split("|") as [SyncCollection, string];
    const out = resolveConflict(c, rid.replace(/^A+/, ""), mine.side, remote);
    if (out.type === "upgrade") throw new Error("unexpected upgrade");
    if (out.type === "take-remote") rec.set(key, { c, side: remote, seq, dirty: false });
    else if (out.type === "keep-local") rec.set(key, { ...mine, seq, dirty: true });
    else if (out.type === "merged") rec.set(key, { c, side: out.side, seq, dirty: true });
    else {
      rec.set(key, { c, side: remote, seq, dirty: false });
      rec.set(`${c}|${id(out.copyId.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(-26))}`, { c, side: out.copy, seq: null, dirty: true });
    }
  };
  return {
    rec,
    edit(c: SyncCollection, n: number, data: Record<string, unknown> | null, at: number) {
      const key = `${c}|${id(n)}`; const cur = rec.get(key);
      if (data === null && !cur) return;
      rec.set(key, { c, side: { v: 1, updatedAt: at, deviceId: device, data }, seq: cur?.seq ?? null, dirty: true });
    },
    /** One round; `lose` drops the answer, as a cut connection does. */
    sync(lose = false) {
      const sent = [...rec].filter(([, l]) => l.dirty);
      const push = sent.map(([key, l]) => {
        const [c, rid] = key.split("|");
        return { c, id: rid, v: l.side.v, baseSeq: l.seq, ...(l.side.data === null ? { deleted: true } : { enc: enc(l.side) }) };
      }) as unknown as SyncV2Change[];
      const r = call(server, device, { since, push });
      if (lose) return;
      r.results.forEach((res, i) => {
        const [key, l] = sent[i]!;
        if (res.status === "accepted") rec.set(key, { ...l, seq: res.seq, dirty: false });
        else if (res.status === "conflict") settle(key, l, dec(res.current), res.current.seq);
        else throw new Error(res.status);
      });
      for (const item of r.changes) {
        const key = `${item.c}|${item.id}`; const mine = rec.get(key);
        if (mine?.seq === item.seq) continue;
        if (mine?.dirty) settle(key, mine, dec(item), item.seq);
        else rec.set(key, { c: item.c, side: dec(item), seq: item.seq, dirty: false });
      }
      since = r.cursor;
    },
    view: () => stableStringify(Object.fromEntries([...rec].filter(([, l]) => l.side.data !== null).map(([k, l]) => [k, l.side.data]))),
  };
}

describe("phones converge against the memory server", () => {
  it.each(Array.from({ length: 60 }, (_, i) => i + 1))("seed %i", (seed) => {
    const r = rng(seed);
    const { server } = setup();
    const phones = Array.from({ length: 2 + r.int(3) }, (_, i) => phone(server, `phone-000${i}`));
    let at = 0;
    for (let step = 0; step < 60; step++) {
      const p = r.pick(phones);
      if (r.int(3) === 0) p.sync(r.int(6) === 0);
      else {
        const c = r.pick(["todo", "ride", "badges"] as const);
        const data = c === "badges" ? { held: { [r.pick(["x", "y"])]: 1 + r.int(5) }, services: r.int(3) } : r.int(5) === 0 ? null : { name: `n${r.int(4)}` };
        const existing = p.rec.get(`${c}|${id(1)}`)?.side.data as { held?: object; services?: number } | undefined;
        // A badge is never taken back on a phone, so an edit adds to what it holds.
        p.edit(c, c === "badges" ? 1 : 1 + r.int(3), c === "badges" && existing ? { held: { ...(data as { held: object }).held, ...existing.held }, services: Math.max(existing.services ?? 0, (data as { services: number }).services) } : data, ++at);
      }
    }
    for (let round = 0; round < 8; round++) for (const p of phones) p.sync();
    for (const p of phones) {
      expect([...p.rec.values()].filter((l) => l.dirty)).toEqual([]);
      expect(p.view()).toBe(phones[0]!.view());
    }
  });
});
