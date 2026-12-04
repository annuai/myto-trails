// The GPX editor's data. The imported file is never changed: edits are recorded beside it, so undo is cheap and a trim can be
// widened again. Pure and browser safe.

/** The imported recording, segments joined. `ele` and `time` (ms since the epoch) are NaN where the file had none. */
export type SourceTrack = {
  lat: Float64Array;
  lon: Float64Array;
  ele: Float32Array;
  time: Float64Array;
  /** The index where each segment of the imported file(s) begins. */
  segmentStarts: number[];
  name: string;
  fileCount: number;
};

/** A point added by the rider. */
export type Pt = { lat: number; lon: number; ele?: number };
/** A named place beside the route. */
export type Place = { id: string; lat: number; lon: number; name: string; note?: string };

/** A run of source indices, both ends included. */
export type Range = { from: number; to: number };

/**
 * What the rider changed. `trim`, `removed` and the two extensions are all in source (recorded) order, whatever `reversed`
 * says; `extendStart` comes before the first source point and `extendEnd` after the last.
 */
export type Edits = {
  name: string;
  /** Source indices, both included. */
  trim: { start: number; end: number };
  /** Sorted and merged. */
  removed: Range[];
  extendStart: Pt[];
  extendEnd: Pt[];
  reversed: boolean;
  /** Point-reduction tolerance in metres. */
  simplifyM: number | null;
  places: Place[];
};

/** One state of the work. Never mutated. */
export type Snapshot = { source: SourceTrack; edits: Edits };
/** Undo and redo. `pending` is the state before a live drag that has not been committed yet. */
export type History = { past: Snapshot[]; present: Snapshot; future: Snapshot[]; pending?: Snapshot };

/** The whole recording (untrimmed, removals applied, no extensions or point reduction), in the direction the rider sees. */
export type FullTrack = { lat: Float64Array; lon: Float64Array; ele: Float32Array; cumKm: Float64Array; srcIndex: Int32Array };

/** The track as edited, in the direction the rider sees. */
export type View = {
  lat: Float64Array;
  lon: Float64Array;
  ele: Float32Array;
  time: Float64Array;
  /** The source index of each point, -1 for an added one. */
  srcIndex: Int32Array;
  cumKm: Float64Array;
  full: FullTrack;
  /** Indices into `full` (both included) of the first and last recorded point still shown. */
  trimInFull: { start: number; end: number };
  places: Place[];
};

/** The numbers shown beside the route. Elevations are null when too few points carry one. */
export type Stats = { distanceKm: number; gainM: number | null; lossM: number | null; minM: number | null; maxM: number | null; points: number; places: number };

/** "start" and "end" as the rider sees them. */
export type Side = "start" | "end";
