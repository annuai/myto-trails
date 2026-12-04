// Undo and redo. A live drag "replaces" the present many times; the following "commit" makes it a single undo step.

import type { History, Snapshot } from "./types";

/** Undo steps kept. */
export const HISTORY_LIMIT = 100;

/**
 * `commit` records a step (with no snapshot it ends a drag), `replace` shows a state without recording it yet, `reset` starts
 * over (a new file or a restored session).
 */
export type HistoryAction =
  | { type: "commit"; snapshot?: Snapshot }
  | { type: "replace"; snapshot: Snapshot }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; snapshot: Snapshot };

/** A history with nothing to undo. */
export const initHistory = (snapshot: Snapshot): History => ({ past: [], present: snapshot, future: [] });

const sameList = (a: unknown[], b: unknown[]) => a === b || (a.length === 0 && b.length === 0);

/** Whether two snapshots would show the same thing, so a drag that ends where it began leaves no undo step. */
function same(a: Snapshot, b: Snapshot): boolean {
  const x = a.edits;
  const y = b.edits;
  return (
    a === b ||
    (a.source === b.source && x.name === y.name && x.trim.start === y.trim.start && x.trim.end === y.trim.end && x.reversed === y.reversed && x.simplifyM === y.simplifyM &&
      sameList(x.removed, y.removed) && sameList(x.extendStart, y.extendStart) && sameList(x.extendEnd, y.extendEnd) && sameList(x.places, y.places))
  );
}

function commit(h: History, snapshot = h.present): History {
  const before = h.pending ?? h.present;
  if (same(before, snapshot)) return h.pending ? { past: h.past, present: before, future: h.future } : h;
  return { past: [...h.past, before].slice(-HISTORY_LIMIT), present: snapshot, future: [] };
}

/** The reducer behind `useReducer`. */
export function historyReducer(h: History, action: HistoryAction): History {
  switch (action.type) {
    case "commit":
      return commit(h, action.snapshot);
    case "replace":
      return action.snapshot === h.present ? h : { ...h, present: action.snapshot, pending: h.pending ?? h.present };
    case "reset":
      return initHistory(action.snapshot);
    case "undo": {
      // An unfinished drag is finished first, so undo goes back to where it began.
      const s = h.pending ? commit(h) : h;
      const previous = s.past[s.past.length - 1];
      return previous ? { past: s.past.slice(0, -1), present: previous, future: [s.present, ...s.future] } : s;
    }
    case "redo": {
      const s = h.pending ? commit(h) : h;
      const [next, ...future] = s.future;
      return next ? { past: [...s.past, s.present], present: next, future } : s;
    }
  }
}
