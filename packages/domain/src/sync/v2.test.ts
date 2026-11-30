import { describe, expect, it } from "vitest";
import { SYNC_V2_LIMITS } from "./limits";
import { specOf } from "./registry";
import { decideV2, parseSyncV2BlobPrepare, parseSyncV2KeyringPut, parseSyncV2Request, type SyncV2Change } from "./v2";

const ID = "A".repeat(26), KEY = "ab".repeat(16);
const put = (o: Record<string, unknown> = {}) => ({ c: "todo", id: ID, v: 1, baseSeq: null, enc: "AAAA", ...o });
const body = (o: Record<string, unknown> = {}) => ({ deviceId: "phone-aaaa", keyId: KEY, since: 0, push: [put()], ...o });
const change = (o: Partial<SyncV2Change> = {}): SyncV2Change => ({ c: "todo", id: ID, v: 1, baseSeq: 4, deleted: false, enc: "AAAA", blobs: [], ...o }) as SyncV2Change;
const stored = { seq: 4, v: 1, deleted: false };
const room = { liveCount: 0 };

describe("decideV2", () => {
  it("accepts a new record, and an edit made from the stored version", () => {
    expect(decideV2(null, change({ baseSeq: null }), room)).toBe("accept");
    expect(decideV2(stored, change(), room)).toBe("accept");
  });
  it("accepts a change to a record the server no longer holds (its tombstone was purged)", () => expect(decideV2(null, change({ baseSeq: 99 }), room)).toBe("accept"));
  it("answers a conflict when the base is not the stored version", () => {
    for (const baseSeq of [null, 3, 5]) expect(decideV2(stored, change({ baseSeq }), room)).toBe("conflict");
  });
  it("refuses an older record version before looking at the base, so an old app is told to update", () => {
    expect(decideV2({ ...stored, v: 2 }, change({ baseSeq: null }), room)).toBe("upgrade");
    expect(decideV2({ ...stored, v: 2 }, change({ deleted: true }), room)).toBe("upgrade");
    expect(decideV2(stored, change({ v: 2 }), room)).toBe("accept");
  });
  it("applies the count quota only to a record that becomes live", () => {
    const full = { liveCount: specOf("todo").quota };
    expect(decideV2(null, change({ baseSeq: null }), full)).toBe("quota");
    expect(decideV2({ ...stored, deleted: true }, change(), full)).toBe("quota");
    expect(decideV2(stored, change(), full)).toBe("accept");
    expect(decideV2(null, change({ deleted: true }), full)).toBe("accept");
  });
  it("refuses a record or a file list that is too large", () => {
    expect(decideV2(null, change({ enc: "A".repeat(SYNC_V2_LIMITS.maxEncChars + 4) }), room)).toBe("too_large");
    expect(decideV2(null, change({ blobs: [ID] }), room)).toBe("too_large");
    expect(decideV2(null, change({ c: "ride", blobs: [ID] }), room)).toBe("accept");
  });
});

describe("parseSyncV2Request", () => {
  const bad = (b: unknown) => expect(parseSyncV2Request(b).ok).toBe(false);

  it("fills the defaults", () => {
    expect(parseSyncV2Request(body())).toEqual({ ok: true, value: { deviceId: "phone-aaaa", keyId: KEY, since: 0, full: true, limit: SYNC_V2_LIMITS.defaultPull, push: [{ c: "todo", id: ID, v: 1, baseSeq: null, deleted: false, enc: "AAAA", blobs: [] }] } });
  });
  it("marks later pages of a full pull as full, and clamps the page size", () => {
    expect(parseSyncV2Request(body({ since: 7 }))).toMatchObject({ value: { full: false } });
    expect(parseSyncV2Request(body({ since: 7, full: true, limit: 9999 }))).toMatchObject({ value: { full: true, limit: SYNC_V2_LIMITS.maxPull } });
  });
  it("reads a delete", () => {
    expect(parseSyncV2Request(body({ push: [{ c: "todo", id: ID, v: 1, baseSeq: 2, deleted: true }] }))).toMatchObject({ value: { push: [{ deleted: true, blobs: [] }] } });
  });
  it("keeps an oversized record so it can be answered on its own", () => expect(parseSyncV2Request(body({ push: [put({ enc: "A".repeat(SYNC_V2_LIMITS.maxEncChars + 4) })] })).ok).toBe(true));
  it("refuses malformed bodies", () => {
    for (const b of [null, [], "x", body({ extra: 1 }), body({ deviceId: "short" }), body({ keyId: "xyz" }), body({ since: -1 }), body({ since: 1.5 }), body({ push: {} }), body({ full: "yes" }), body({ limit: "5" })]) bad(b);
    bad(body({ push: Array.from({ length: SYNC_V2_LIMITS.maxChanges + 1 }, (_, i) => put({ id: String(i).padStart(26, "A") })) }));
  });
  it("refuses malformed changes", () => {
    for (const c of [
      null, put({ c: "moment" }), put({ id: "abc" }), put({ id: "a".repeat(26) }), put({ v: 0 }), put({ v: 40_000 }), put({ baseSeq: 0 }), put({ baseSeq: undefined }), put({ enc: 3 }), put({ enc: "" }),
      put({ enc: "not base64!" }), put({ deleted: true }), put({ enc: undefined }), put({ blobs: "x" }), put({ blobs: ["x"] }), put({ c: "ride", blobs: Array(9).fill(ID) }), put({ localId: "leak" }),
    ]) bad(body({ push: [c] }));
  });
  it("refuses the same record twice in one push", () => bad(body({ push: [put(), put()] })));
});

describe("parseSyncV2KeyringPut", () => {
  const keyring = { v: 1, keyId: KEY, pass: {} };
  it("reads the key id and keeps the keyring as it came", () => expect(parseSyncV2KeyringPut({ keyring, ifVersion: 0 })).toEqual({ ok: true, value: { keyring, keyId: KEY, ifVersion: 0 } }));
  it("refuses a missing key id, a bad version or a keyring over 4 KB", () => {
    for (const b of [null, { keyring }, { keyring: { v: 1 }, ifVersion: 0 }, { keyring, ifVersion: -1 }, { keyring: { ...keyring, pad: "x".repeat(5000) }, ifVersion: 0 }]) expect(parseSyncV2KeyringPut(b).ok).toBe(false);
  });
});

describe("parseSyncV2BlobPrepare", () => {
  it("reads the files asked for, and leaves an oversized one to be answered on its own", () => {
    const items = [{ id: ID, class: "media", bytes: SYNC_V2_LIMITS.maxBlobBytes + 1 }];
    expect(parseSyncV2BlobPrepare({ items })).toEqual({ ok: true, value: { items } });
  });
  it("refuses bad ids, classes, sizes, repeats and long lists", () => {
    const f = { id: ID, class: "track", bytes: 1 };
    for (const items of [[{ ...f, id: "x" }], [{ ...f, class: "video" }], [{ ...f, bytes: 0 }], [f, f], Array(SYNC_V2_LIMITS.maxPrepare + 1).fill(f), "x"]) expect(parseSyncV2BlobPrepare({ items }).ok).toBe(false);
  });
});
