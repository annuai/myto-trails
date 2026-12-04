// The edited route as GPX text.

import { writeGpx, type GpxPoint } from "@/lib/gpx/write";
import type { Snapshot } from "./types";
import { buildView } from "./view";

/** What goes into the file besides the line. */
export type ExportOptions = { keepTime: boolean; includePlaces: boolean };

/** Points measured to estimate the size of a long track. */
const SAMPLE = 2000;

function write(s: Snapshot, o: ExportOptions, indices: number[]): string {
  const view = buildView(s);
  // A reversed ride's clock would run backwards, so its times are left out.
  const timed = o.keepTime && !s.edits.reversed;
  const points = indices.map((i): GpxPoint => {
    const p: GpxPoint = { lat: view.lat[i]!, lon: view.lon[i]! };
    if (!Number.isNaN(view.ele[i]!)) p.ele = view.ele[i]!;
    if (timed && !Number.isNaN(view.time[i]!)) p.time = view.time[i]!;
    return p;
  });
  return writeGpx({
    name: s.edits.name.trim() || "Track",
    points,
    waypoints: o.includePlaces ? view.places.map((p) => ({ lat: p.lat, lon: p.lon, name: p.name, desc: p.note })) : [],
  });
}

/** The whole file. */
export const toGpx = (s: Snapshot, options: ExportOptions): string => write(s, options, Array.from({ length: buildView(s).lat.length }, (_, i) => i));

/** The size of `toGpx` in bytes: exact up to 2,000 points, estimated from a sample beyond that. */
export function estimateBytes(s: Snapshot, options: ExportOptions): number {
  const n = buildView(s).lat.length;
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  if (n <= SAMPLE) return bytes(toGpx(s, options));
  const empty = bytes(write(s, options, []));
  const sample = bytes(write(s, options, Array.from({ length: SAMPLE }, (_, k) => Math.floor((k * n) / SAMPLE))));
  return Math.round(empty + ((sample - empty) * n) / SAMPLE);
}

/** The file sent to "Submit a trail": places included, no timestamps (they say when the rider was where). */
export const handoffGpx = (s: Snapshot): string => toGpx(s, { keepTime: false, includePlaces: true });

/** A download name that is safe on any system. */
export function fileName(name: string): string {
  const base = name
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N} _-]+/gu, " ")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
  return `${base || "track"}.gpx`;
}
