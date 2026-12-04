// @vitest-environment node
import { describe, expect, it } from "vitest";
import { rename, setTrim } from "./edits";
import { snapshotOf } from "./fixtures";
import { HISTORY_LIMIT, historyReducer, initHistory, type HistoryAction } from "./history";
import type { History } from "./types";

const s = snapshotOf();
const run = (...actions: HistoryAction[]): History => actions.reduce(historyReducer, initHistory(s));
const a = rename(s, "a");
const b = rename(s, "b");

describe("historyReducer", () => {
  it("undoes and redoes, and a new step forgets the redo", () => {
    const h = run({ type: "commit", snapshot: a }, { type: "commit", snapshot: b }, { type: "undo" });
    expect(h.present).toBe(a);
    expect(historyReducer(h, { type: "redo" }).present).toBe(b);
    expect(historyReducer(h, { type: "commit", snapshot: s }).future).toEqual([]);
    expect(run({ type: "undo" }, { type: "redo" })).toEqual(initHistory(s));
  });

  it("ignores a commit that changes nothing", () => {
    expect(run({ type: "commit", snapshot: s }, { type: "commit" }).past).toEqual([]);
  });

  it("keeps at most 100 steps", () => {
    const actions = Array.from({ length: 130 }, (_, i): HistoryAction => ({ type: "commit", snapshot: rename(s, `n${i}`) }));
    const h = run(...actions);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]!.edits.name).toBe("n29");
  });

  const x = setTrim(s, { startKm: 0.2 });
  const y = setTrim(s, { startKm: 0.5 });
  const drag: HistoryAction[] = [{ type: "replace", snapshot: x }, { type: "replace", snapshot: y }];

  it("makes a whole drag one step", () => {
    const live = run(...drag);
    expect(live.present).toBe(y);
    expect(live.past).toEqual([]);
    const h = historyReducer(live, { type: "commit" });
    expect(h).toEqual({ past: [s], present: y, future: [] });
    expect(historyReducer(h, { type: "undo" }).present).toBe(s);
  });

  it("finishes an open drag before undoing", () => {
    const h = run(...drag, { type: "undo" });
    expect(h.present).toBe(s);
    expect(h.future).toEqual([y]);
  });

  it("leaves no step when a drag ends where it began", () => {
    const back = setTrim(x, { startKm: 0 });
    const h = run({ type: "commit", snapshot: a }, { type: "undo" }, ...drag, { type: "replace", snapshot: back }, { type: "commit" });
    expect(h).toEqual({ past: [], present: s, future: [a] });
  });

  it("resets", () => {
    expect(run(...drag, { type: "reset", snapshot: b })).toEqual(initHistory(b));
  });
});
