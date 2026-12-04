// The rider's choice of units, kept in this browser.

import { useSyncExternalStore } from "react";
import type { Units } from "./model/format";

const KEY = "mt-gpx-units";
const listeners = new Set<() => void>();
// Used only when the browser refuses storage (private windows, blocked site data), so the choice still works for this visit.
let unsaved: Units | null = null;

function read(): Units {
  if (unsaved) return unsaved;
  try {
    return window.localStorage.getItem(KEY) === "imperial" ? "imperial" : "metric";
  } catch {
    return "metric";
  }
}

function write(units: Units): void {
  try {
    window.localStorage.setItem(KEY, units);
    unsaved = null;
  } catch {
    unsaved = units;
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab may change it.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The chosen units and how to change them. The server always renders metric, so hydration matches before the choice applies. */
export function useUnits(): [Units, (units: Units) => void] {
  return [useSyncExternalStore(subscribe, read, () => "metric"), write];
}
