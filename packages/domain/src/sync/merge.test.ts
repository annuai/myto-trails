import { describe, expect, it } from "vitest";
import { joinBadges, joinLww, joinSettings, stableStringify, type LiveSide, type SyncSide } from "./merge";
import { resolveConflict } from "./registry";
import { badgesSide, lwwSide, rng, settingsSide, type Rng } from "./testRandom";

const same = (a: unknown, b: unknown) => expect(stableStringify(a)).toBe(stableStringify(b));
const side = (o: Partial<SyncSide> = {}): SyncSide => ({ v: 1, updatedAt: 100, deviceId: "phone-aaaa", data: { name: "x" }, ...o });
const live = (o: Partial<LiveSide> = {}) => side(o) as LiveSide;

describe("stableStringify", () => {
  it("ignores key order and drops undefined, like the phone's hash input", () => {
    expect(stableStringify({ b: 1, a: [undefined, { d: undefined, c: 2 }] })).toBe('{"a":[null,{"c":2}],"b":1}');
  });
});

// The merge rules run on every phone in whatever order changes arrive, so each must be idempotent, commutative and associative.
describe.each([
  ["lww", joinLww, lwwSide],
  ["settings", joinSettings, settingsSide],
  ["badges", joinBadges, badgesSide],
] as const)("%s join properties", (_name, join, gen: (r: Rng) => SyncSide) => {
  const cases = Array.from({ length: 600 }, (_, i) => { const r = rng(i + 1); return { r, a: gen(r), b: gen(r), c: gen(r) }; });

  it("is idempotent", () => {
    for (const { a, b } of cases) {
      same(join(a, a), a);
      const ab = join(a, b);
      same(join(ab, a), ab);
      same(join(ab, b), ab);
    }
  });
  it("is commutative", () => { for (const { a, b } of cases) same(join(a, b), join(b, a)); });
  it("is associative", () => { for (const { a, b, c } of cases) same(join(join(a, b), c), join(a, join(b, c))); });
  it("gives one result whatever order many changes arrive in, repeats included", () => {
    for (const { r } of cases.slice(0, 150)) {
      const xs = Array.from({ length: 6 }, () => gen(r));
      const expected = xs.reduce(join);
      const shuffled = [...xs, ...xs].map((x) => [r.next(), x] as const).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
      same(shuffled.reduce(join), expected);
    }
  });
  it("does not change its inputs", () => {
    for (const { a, b } of cases.slice(0, 50)) { const before = stableStringify([a, b]); join(a, b); expect(stableStringify([a, b])).toBe(before); }
  });
});

describe("joinLww", () => {
  it("takes the later edit, and on a tie the larger device id", () => {
    expect(joinLww(side({ updatedAt: 1 }), side({ updatedAt: 2, data: { n: 2 } })).data).toEqual({ n: 2 });
    expect(joinLww(side({ deviceId: "phone-bbbb", data: { n: "b" } }), side({ data: { n: "a" } })).data).toEqual({ n: "b" });
  });
  it("keeps an edit over a delete, however new the delete is", () => {
    expect(joinLww(side({ updatedAt: 1 }), side({ updatedAt: 9, data: null })).data).toEqual({ name: "x" });
  });
  it("keeps the highest record version", () => expect(joinLww(side({ v: 2, updatedAt: 1 }), side({ v: 1, updatedAt: 2 })).v).toBe(2));
});

describe("joinSettings", () => {
  it("merges field by field, each by its own time", () => {
    const a = live({ data: { fields: { "region.unit": { at: 5, v: "mi" }, "region.home": { at: 1, v: "IN" } } } });
    const b = live({ updatedAt: 200, data: { fields: { "region.unit": { at: 2, v: "km" }, "region.home": { at: 3, v: "NP" } } } });
    expect(joinSettings(a, b).data).toEqual({ fields: { "region.unit": { at: 5, v: "mi" }, "region.home": { at: 3, v: "NP" } } });
  });
  it("lets a newer removal (no value) beat an older value", () => {
    const a = live({ data: { fields: { "alarms.trip:t1": { at: 5 } } } });
    const b = live({ data: { fields: { "alarms.trip:t1": { at: 4, v: { leadMin: 10 } } } } });
    expect((joinSettings(a, b).data as { fields: unknown }).fields).toEqual({ "alarms.trip:t1": { at: 5 } });
  });
  it("drops malformed stamps instead of letting them win", () => {
    const a = live({ data: { fields: { "region.unit": { at: "9", v: "mi" } } } });
    const b = live({ data: { fields: { "region.unit": { at: 1, v: "km" } } } });
    expect((joinSettings(a, b).data as { fields: unknown }).fields).toEqual({ "region.unit": { at: 1, v: "km" } });
  });
});

describe("joinBadges", () => {
  it("keeps every badge with its earliest date, and the larger service count", () => {
    const a = live({ data: { held: { first: 10, night: 4 }, services: 3 } });
    const b = live({ data: { held: { first: 7, hundred: 9 }, services: 1 } });
    expect(joinBadges(a, b).data).toEqual({ held: { first: 7, night: 4, hundred: 9 }, services: 3 });
  });
});

describe("resolveConflict", () => {
  const A = "phone-aaaa", B = "phone-bbbb";

  it("adopts a copy equal to this phone's own", () => {
    expect(resolveConflict("ride", "r1", side({ deviceId: A, updatedAt: 5 }), side({ deviceId: B }))).toEqual({ type: "take-remote" });
    expect(resolveConflict("todo", "t1", side(), side())).toEqual({ type: "take-remote" });
  });

  it("forks a ride changed on two phones, with the server's copy keeping the id", () => {
    const local = side({ deviceId: A, data: { name: "Hill loop" } }), remote = side({ deviceId: B, data: { name: "Hills" } });
    expect(resolveConflict("ride", "r1", local, remote)).toEqual({ type: "fork", copyId: "r1~phoneaaaa", copy: { ...local, data: { name: "Hill loop (other phone)" } } });
  });

  it("names a nameless ride copy and keeps the name short", () => {
    const out = resolveConflict("ride", "r1", side({ data: { a: 1 } }), side({ deviceId: B }));
    expect(out.type === "fork" && out.copy.data.name).toBe("Ride (other phone)");
    const long = resolveConflict("ride", "r1", side({ data: { name: "n".repeat(90) } }), side({ deviceId: B }));
    expect(long.type === "fork" && (long.copy.data.name as string).length).toBe(80);
  });

  it("keeps both rides' contents whichever phone resolves, and is stable when retried", () => {
    for (let i = 1; i <= 300; i++) {
      const r = rng(i);
      const x: SyncSide = { ...lwwSide(r), v: 1, deviceId: A }, y: SyncSide = { ...lwwSide(r), v: 1, deviceId: B };
      const kept = (local: SyncSide, remote: SyncSide) => {
        const o = resolveConflict("ride", "r1", local, remote);
        expect(resolveConflict("ride", "r1", local, remote)).toEqual(o);
        if (o.type === "upgrade") throw new Error("rides here are all version 1");
        const sides = o.type === "fork" ? [remote, o.copy] : o.type === "take-remote" ? [remote] : o.type === "keep-local" ? [local] : [o.side];
        return sides.map((s) => stableStringify(s.data).replaceAll(" (other phone)", "").replaceAll('"name":"Ride",', "").replaceAll(',"name":"Ride"', "").replaceAll('{"name":"Ride"}', "{}")).sort();
      };
      expect(kept(x, y)).toEqual(kept(y, x));
    }
  });

  // A push whose answer was lost, followed by another edit, comes back as a conflict with this phone's own write.
  it("never forks or resurrects against this phone's own earlier write", () => {
    const mine = side({ updatedAt: 100, data: { name: "old" } });
    expect(resolveConflict("ride", "r1", side({ updatedAt: 200, data: { name: "new" } }), mine)).toEqual({ type: "keep-local" });
    expect(resolveConflict("ride", "r1", side({ updatedAt: 200, data: null }), mine)).toEqual({ type: "keep-local" });
    expect(resolveConflict("todo", "t1", side({ updatedAt: 200, data: null }), mine)).toEqual({ type: "keep-local" });
    expect(resolveConflict("ride", "r1", side({ updatedAt: 50, data: { name: "stale" } }), mine)).toEqual({ type: "take-remote" });
  });

  it("keeps the edit when the other side is a delete from another phone", () => {
    expect(resolveConflict("ride", "r1", side({ data: null, updatedAt: 999 }), side({ deviceId: B }))).toEqual({ type: "take-remote" });
    expect(resolveConflict("ride", "r1", side({ deviceId: A }), side({ deviceId: B, data: null, updatedAt: 999 }))).toEqual({ type: "keep-local" });
    expect(resolveConflict("todo", "t1", side({ data: null }), side({ deviceId: B, data: null }))).toEqual({ type: "take-remote" });
  });

  it("asks for an app update instead of merging a newer record version", () => {
    expect(resolveConflict("todo", "t1", side(), side({ v: 2, deviceId: B }))).toEqual({ type: "upgrade" });
    expect(resolveConflict("trip", "t1", side(), side({ v: 3, deviceId: B }))).toEqual({ type: "upgrade" });
  });

  it("raises a winning older-version trip to the stored version, so the server takes it", () => {
    const out = resolveConflict("trip", "t1", side({ updatedAt: 300, data: { name: "mine" } }), side({ v: 2, deviceId: B }));
    expect(out).toEqual({ type: "merged", side: { v: 2, updatedAt: 300, deviceId: A, data: { name: "mine" } } });
  });

  it("returns the field merge for settings, then settles on the next look", () => {
    const local = live({ data: { fields: { "region.unit": { at: 5, v: "mi" } } } });
    const remote = live({ deviceId: B, data: { fields: { "region.home": { at: 1, v: "IN" } } } });
    const out = resolveConflict("settings", "settings", local, remote);
    expect(out.type).toBe("merged");
    if (out.type !== "merged") return;
    expect(resolveConflict("settings", "settings", out.side, out.side)).toEqual({ type: "take-remote" });
  });

  it("never drops settings because this phone wrote last", () => {
    const stored = live({ data: { fields: { "region.home": { at: 1, v: "IN" } } } });
    const out = resolveConflict("settings", "settings", live({ updatedAt: 200, data: { fields: {} } }), stored);
    expect(out).toEqual({ type: "take-remote" });
  });
});
