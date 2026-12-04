"use client";

// The occasional tools (reverse, cut a section, GPS spikes, fewer points, extend, append), closed by default.

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { haversineKm } from "@moto-trails/domain";
import { GPX_MAX_BYTES, type LatLon } from "@/lib/gpx/rules";
import { Button } from "@/ui/Button/Button";
import { Disclosure } from "@/ui/Disclosure/Disclosure";
import { Notice } from "@/ui/Notice/Notice";
import { GpxDrop } from "./EmptyState";
import { readGpxFile } from "./import";
import type { MapMode, Pick } from "./interaction";
import { findSpikes } from "./model/detect";
import { appendTrack, extend, removePoints, removeRange, reverse, setSimplify } from "./model/edits";
import { estimateBytes } from "./model/export";
import { formatDistance, type Units } from "./model/format";
import type { Side, Snapshot, SourceTrack, View } from "./model/types";
import { buildView } from "./model/view";

export type MoreToolsProps = {
  snapshot: Snapshot;
  /** `buildView(snapshot)`. */
  view: View;
  units: Units;
  /** Records one undo step. Passing the same snapshot does nothing. */
  commit: (next: Snapshot) => void;
  mapMode: MapMode;
  /** "pick-point" asks the rider to choose a spot; it arrives as `pick` and the mode returns to "idle". */
  setMapMode: (mode: MapMode) => void;
  /** The last spot chosen in "pick-point" mode: a new object per choice. Cleared on undo, redo and a new file. */
  pick: Pick | null;
};

/** A gap this long between two joined files is pointed out. */
const WIDE_GAP_KM = 5;
const DEFAULT_TOLERANCE_M = 5;

/** The tools behind "More tools". */
export function MoreTools(props: MoreToolsProps) {
  const [open, setOpen] = useState(false);
  return (
    <Disclosure
      summary="More tools"
      onToggle={(next) => {
        setOpen(next);
        // A map selection started here has nowhere to go once the tools are shut.
        if (!next && props.mapMode === "pick-point") props.setMapMode("idle");
      }}
    >
      {/* Only while open: finding spikes and sizing the file would otherwise run on every step of a trim drag. */}
      {open ? <Tools {...props} /> : null}
    </Disclosure>
  );
}

function Tools(props: MoreToolsProps) {
  const { snapshot, commit } = props;
  return (
    <div className="flex flex-col divide-y divide-border">
      <Tool title="Reverse" text="Ride the route the other way.">
        <Button variant="secondary" size="sm" onClick={() => commit(reverse(snapshot))}>Reverse route</Button>
      </Tool>
      <PickTools {...props} />
      <Spikes {...props} />
      <FewerPoints {...props} />
      <Append {...props} />
    </div>
  );
}

function Tool({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2 py-4">
      <div>
        <h3 id={id} className="text-sm font-semibold">{title}</h3>
        <p className="text-sm text-muted">{text}</p>
      </div>
      {children}
    </section>
  );
}

/** A tool waiting for spots on the map. It holds the view it started on: its point numbers mean nothing in any other. */
type Job = { view: View } & ({ kind: "cut"; from?: number; to?: number } | { kind: "extend"; side: Side; to?: LatLon });

function withPick(job: Job, pick: Pick): Job {
  if (job.kind === "extend") return job.to ? job : { ...job, to: pick.latLon };
  if (job.from === undefined) return { ...job, from: pick.index };
  return job.to === undefined ? { ...job, to: pick.index } : job;
}

/** Cut and extend, together because only one of them can be waiting for the map. */
function PickTools({ snapshot, view, units, commit, mapMode, setMapMode, pick }: MoreToolsProps) {
  const [stored, setJob] = useState<Job | null>(null);
  // A spot chosen before this tool was shown is not for it.
  const [seen, setSeen] = useState(pick);
  if (pick !== seen) {
    setSeen(pick);
    if (pick && stored && stored.view === view) setJob(withPick(stored, pick));
  }
  const job = stored && stored.view === view ? stored : null;
  const picking = mapMode === "pick-point";

  // The editor leaves selection mode after each spot, so the second end of a cut has to be asked for again.
  const second = job?.kind === "cut" && job.from !== undefined && job.to === undefined ? job.from : null;
  useEffect(() => {
    if (second !== null) setMapMode("pick-point");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new first point re-arms the map; Esc must stay cancelled
  }, [second]);

  const start = (next: Job) => {
    setJob(next);
    setMapMode("pick-point");
  };
  const cancel = () => {
    setJob(null);
    if (picking) setMapMode("idle");
  };
  const apply = (next: Snapshot) => {
    setJob(null);
    commit(next);
  };
  const cancelButton = <Button variant="tertiary" size="sm" onClick={cancel}>Cancel</Button>;
  const waiting = (message: string) => (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="text-sm font-medium">{message}</p>
      {cancelButton}
    </div>
  );

  let cut: ReactNode = <Button variant="secondary" size="sm" onClick={() => start({ kind: "cut", view })}>Choose two points</Button>;
  if (job?.kind === "cut") {
    if (job.from !== undefined && job.to !== undefined) {
      const a = Math.min(job.from, job.to);
      const b = Math.max(job.from, job.to);
      const next = a === b ? snapshot : removeRange(snapshot, a, b);
      cut = (
        <Confirm
          message={a === b ? "Those are the same point. Cancel and choose two different points." : next === snapshot ? "That would leave no route. Cancel and choose a shorter section." : `The chosen section is ${formatDistance(view.cumKm[b]! - view.cumKm[a]!, units)} long.`}
          action={next === snapshot ? null : { label: "Cut", run: () => apply(next) }}
          cancel={cancelButton}
        />
      );
    } else if (picking) cut = waiting(job.from === undefined ? "Choose the first point on the map." : "Now choose the second point.");
  }

  let extension: ReactNode = (
    <div className="flex flex-wrap gap-2">
      {(["start", "end"] as const).map((side) => (
        <Button key={side} variant="secondary" size="sm" onClick={() => start({ kind: "extend", side, view })}>Extend the {side}</Button>
      ))}
    </div>
  );
  if (job?.kind === "extend") {
    if (job.to) {
      const at = job.side === "start" ? 0 : view.lat.length - 1;
      const km = haversineKm({ lat: view.lat[at]!, lon: view.lon[at]! }, job.to);
      const next = extend(snapshot, job.side, job.to);
      extension = (
        <Confirm
          message={next === snapshot ? `That is already the ${job.side}. Cancel and choose another spot.` : `Adds a straight line of ${formatDistance(km, units)} to the ${job.side}. It does not follow roads.`}
          action={next === snapshot ? null : { label: "Add straight line", run: () => apply(next) }}
          cancel={cancelButton}
        />
      );
    } else if (picking) extension = waiting(`Choose on the map where the route should ${job.side}.`);
  }

  return (
    <>
      <Tool title="Cut a section" text="Remove a part from the middle of the route.">{cut}</Tool>
      <Tool title="Extend" text="Draw a straight line from either end to a spot you choose.">{extension}</Tool>
    </>
  );
}

/** What is about to happen, and the button that does it. */
function Confirm({ message, action, cancel }: { message: string; action: { label: string; run: () => void } | null; cancel: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  // The last spot was chosen on the map, which on a small screen is out of sight of this: focus brings it back.
  useEffect(() => root.current?.querySelector("button")?.focus(), []);
  return (
    <div ref={root} className="flex flex-col gap-2">
      <p role="status" className="text-sm font-medium">{message}</p>
      <div className="flex flex-wrap gap-2">
        {action ? <Button variant="primary" size="sm" onClick={action.run}>{action.label}</Button> : null}
        {cancel}
      </div>
    </div>
  );
}

const count = (n: number, noun: string) => `${n.toLocaleString("en-GB")} ${noun}${n === 1 ? "" : "s"}`;

function Spikes({ snapshot, view, commit }: MoreToolsProps) {
  // Deferred so a long route does not stall a drag; the button waits until the count matches what is on screen.
  const current = useDeferredValue(view);
  const spikes = useMemo(() => findSpikes(current), [current]);
  const stale = current !== view;
  return (
    <Tool title="GPS spikes" text="Points where the recorder jumped away from the road.">
      {spikes.length === 0 ? (
        <p className="text-sm font-medium">No spikes found.</p>
      ) : (
        <div>
          <Button variant="secondary" size="sm" disabled={stale} onClick={() => commit(removePoints(snapshot, spikes))}>Remove {count(spikes.length, "point")}</Button>
        </div>
      )}
    </Tool>
  );
}

const fileSize = (bytes: number) => (bytes < 100 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function FewerPoints({ snapshot, units, commit }: MoreToolsProps) {
  const id = useId();
  const applied = snapshot.edits.simplifyM;
  const [chosen, setChosen] = useState<number | null>(null);
  const metres = chosen ?? applied ?? DEFAULT_TOLERANCE_M;
  const wanted = useDeferredValue(metres);
  const preview = useMemo(() => {
    const next = setSimplify(snapshot, wanted);
    return {
      next,
      before: buildView(setSimplify(snapshot, null)).lat.length,
      after: buildView(next).lat.length,
      // The same file an upload would send, as in the readiness check.
      bytes: estimateBytes(next, { keepTime: false, includePlaces: true }),
    };
  }, [snapshot, wanted]);
  const offset = formatDistance(metres / 1000, units);
  return (
    <Tool title="Reduce points" text="Makes a smaller file that keeps the shape of the route.">
      <label htmlFor={id} className="text-sm font-medium">The line may move by up to {offset}</label>
      <input id={id} type="range" min={1} max={25} step={1} value={metres} aria-valuetext={offset} onChange={(e) => setChosen(Number(e.target.value))} className="min-h-11 w-full accent-accent" />
      <p role="status" className="text-sm">
        {preview.before.toLocaleString("en-GB")} points become {preview.after.toLocaleString("en-GB")}. About {fileSize(preview.bytes)} of the {GPX_MAX_BYTES / 1024 / 1024} MB upload limit.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={wanted !== metres || metres === applied} onClick={() => {
          setChosen(null);
          commit(preview.next);
        }}>Reduce points</Button>
        {applied !== null ? (
          <Button variant="tertiary" size="sm" onClick={() => {
            setChosen(null);
            commit(setSimplify(snapshot, null));
          }}>Keep every point</Button>
        ) : null}
      </div>
    </Tool>
  );
}

/** The straight-line distance from the last recorded point shown to where the other file begins. */
function gapKm(view: View, other: SourceTrack): number {
  let last = view.lat.length - 1;
  // A straight-line extension at this end is dropped by the join, so it does not count.
  while (last > 0 && view.srcIndex[last] === -1) last--;
  return haversineKm({ lat: view.lat[last]!, lon: view.lon[last]! }, { lat: other.lat[0]!, lon: other.lon[0]! });
}

function Append(props: MoreToolsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Held with the joined recording, so undo or a new file takes the message away.
  const [added, setAdded] = useState<{ source: SourceTrack; gapKm: number } | null>(null);
  // Reading takes a while: the file joins the route as it is when reading ends, not as it was.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function onFile(file: File) {
    const { source } = latest.current.snapshot;
    setBusy(true);
    setError(null);
    const result = await readGpxFile(file);
    // Shut, cleared or replaced by another file meanwhile: joining now would surprise.
    if (!alive.current) return;
    setBusy(false);
    if (latest.current.snapshot.source !== source) return;
    if (!result.ok) return setError(result.message);
    const { snapshot, view, commit } = latest.current;
    const next = appendTrack(snapshot, result);
    setAdded({ source: next.source, gapKm: gapKm(view, result.source) });
    commit(next);
  }

  const done = added && added.source === props.snapshot.source ? added : null;
  return (
    <Tool title="Add another GPX" text="Joins a second recording, and its places, to the end of this route.">
      <GpxDrop busy={busy} error={error} onFile={(file) => void onFile(file)} />
      {done ? (
        done.gapKm > WIDE_GAP_KM ? (
          <Notice tone="caution" title="Added, with a wide gap">
            <p className="text-sm">The two parts are {formatDistance(done.gapKm, props.units)} apart, so a straight line joins them. Undo if this is the wrong file.</p>
          </Notice>
        ) : (
          <p role="status" className="text-sm font-medium">Added to the end of the route.</p>
        )
      ) : null}
    </Tool>
  );
}
