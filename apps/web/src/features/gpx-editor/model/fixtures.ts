// Snapshots for tests.

import { line, makeGpx, type P } from "@/lib/gpx/fixtures";
import { parseGpx } from "@/lib/gpx/parse";
import { initialSnapshot } from "./edits";
import { fromParsed } from "./source";
import type { Snapshot } from "./types";

/** A snapshot of an imported file holding `points`, plus extra GPX such as waypoints. */
export function snapshotOf(points: P[] = line(11), extra = ""): Snapshot {
  const parsed = parseGpx(makeGpx(points, extra));
  if (!parsed.ok) throw new Error(parsed.error);
  const { source, places } = fromParsed(parsed);
  return initialSnapshot(source, places);
}
