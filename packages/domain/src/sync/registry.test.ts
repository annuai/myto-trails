import { describe, expect, it } from "vitest";
import * as domain from "../index";
import { SYNC_V2_LIMITS, canSyncMedia } from "./limits";
import { SYNC_COLLECTIONS, SYNC_REGISTRY, attachTripLines, detachTripLines, isSyncCollection, isSyncedSettingKey, pushVersion, recordBytes, specOf } from "./registry";

describe("registry", () => {
  it("lists every collection the server will accept, each with sane limits", () => {
    expect([...SYNC_COLLECTIONS].sort()).toEqual(["badges", "bike", "contact", "document", "fuel", "journal_entry", "journal_title", "licence", "medical", "place", "ride", "saved_place", "settings", "todo", "trip", "vehicle"]);
    for (const c of SYNC_COLLECTIONS) {
      const s = SYNC_REGISTRY[c];
      expect(s.name).toBe(c);
      expect(c).toMatch(/^[a-z][a-z0-9_]{1,31}$/); // the database check on sync_item.collection
      expect(s.quota).toBeGreaterThan(0);
      expect(s.maxRecordBytes).toBeGreaterThan(0);
      expect(s.blobs?.maxRefs ?? 0).toBeLessThanOrEqual(SYNC_V2_LIMITS.maxBlobRefs);
    }
  });
  it("does not treat object prototype names as collections", () => {
    for (const bad of ["constructor", "__proto__", "moment", "", 3]) expect(isSyncCollection(bad)).toBe(false);
    expect(isSyncCollection("ride")).toBe(true);
  });
  it("puts files in the right quota: photos, voice and documents are media, geometry is track", () => {
    expect(specOf("ride").blobs?.class).toBe("track");
    expect(specOf("trip").blobs?.class).toBe("track");
    expect(specOf("journal_entry").blobs?.class).toBe("media");
    expect(specOf("document").blobs?.class).toBe("media");
    expect(specOf("todo").blobs).toBeNull();
  });
  it("lets one encrypted record and its envelope fit under the API's 64 KB body cap", () => {
    expect(SYNC_V2_LIMITS.maxEncChars + 2048).toBeLessThan(64 * 1024);
    expect(specOf("trip").maxRecordBytes).toBeGreaterThanOrEqual(96 * 1024);
  });
  // The phone encrypts files up to 8 MB; the stored file adds a 4 byte magic and 40 bytes for each 64 KB chunk.
  it("takes the largest file the phone encrypts", () => expect(SYNC_V2_LIMITS.maxBlobBytes).toBeGreaterThanOrEqual(4 + 8 * 1024 * 1024 + 128 * 40));
  it("counts bytes, not characters", () => expect(recordBytes({ a: "é€😀" })).toBe(new TextEncoder().encode('{"a":"é€😀"}').length));
});

describe("trip versions", () => {
  const trip = (stop: Record<string, unknown>) => ({ name: "t", days: [{ id: "d1", stops: [{ id: "s1", name: "Fuel", kind: "fuel", ...stop }] }] });
  it("is 1 for a trip an older app understands, 2 once a stop has a place or a line", () => {
    expect(pushVersion("trip", trip({ etaMin: 3 }))).toBe(1);
    for (const f of ["point", "detail", "via", "line"]) expect(pushVersion("trip", trip({ [f]: {} }))).toBe(2);
    expect(pushVersion("trip", { name: "no days", days: "junk" })).toBe(1);
  });
  it("never goes back below the version already stored", () => expect(pushVersion("trip", trip({}), 2)).toBe(2));
  it("is 1 for other collections", () => expect(pushVersion("todo", { point: 1 })).toBe(1));
});

describe("trip lines", () => {
  const data = { name: "t", future: 1, days: [{ id: "d1", stops: [{ id: "s1", line: [[1, 2]], via: true }, { id: "s2" }] }, { id: "d2" }, { id: "d3", stops: [{ id: "s3", line: "abc" }] }] };

  it("takes the imported lines out of the record and puts them back exactly", () => {
    const before = JSON.stringify(data);
    const out = detachTripLines(data);
    expect(JSON.stringify(data)).toBe(before);
    expect(JSON.stringify(out.data)).not.toContain('"line"');
    expect(out.lines).not.toBeNull();
    expect(attachTripLines({ ...out.data, linesBlob: "ID" }, out.lines)).toEqual(data);
  });
  it("leaves a trip without lines alone", () => {
    const plain = { name: "t", days: [{ id: "d1", stops: [{ id: "s2" }] }] };
    expect(detachTripLines(plain)).toEqual({ data: plain, lines: null });
    expect(attachTripLines(plain, null)).toEqual(plain);
  });
  it("brings a long imported route under the record limit", () => {
    const line = Array.from({ length: 20_000 }, (_, i) => [12 + i / 1e5, 77 + i / 1e5]);
    const big = { name: "t", days: [{ id: "d1", stops: [{ id: "s1", line }] }] };
    expect(recordBytes(big)).toBeGreaterThan(specOf("trip").maxRecordBytes);
    expect(recordBytes(detachTripLines(big).data)).toBeLessThan(1000);
  });
});

describe("settings keys", () => {
  it("syncs the agreed settings and keeps haptics and consent on the phone", () => {
    for (const k of ["region.unit", "region.home", "route.avoidTolls", "appearance.inverted", "appearance.mapTilt", "notifications.todos", "alarms.trip:abc"]) expect(isSyncedSettingKey(k)).toBe(true);
    for (const k of ["appearance.haptics", "appearance.speedTicks", "appearance.crashReports", "appearance.usageStats", "route.voice", "alarms.", "notifications.", "region.emergencyOverride"]) expect(isSyncedSettingKey(k)).toBe(false);
  });
});

describe("package surface", () => {
  it("keeps the legacy exports and adds v2, without shipping the test server", () => {
    for (const name of ["decideSync", "forkId", "isSyncId", "isSyncKind", "SYNC_KINDS", "SYNC_LIMITS", "decideV2", "parseSyncV2Request", "resolveConflict", "SYNC_REGISTRY", "SYNC_V2_LIMITS", "canSyncMedia"]) expect(domain).toHaveProperty(name);
    expect(domain).not.toHaveProperty("createMemorySyncServer");
  });
  it("lets everyone sync media for now", () => {
    expect(canSyncMedia()).toBe(true);
    expect(canSyncMedia([{ kind: "organiser", status: "cancelled" }])).toBe(true);
  });
});
