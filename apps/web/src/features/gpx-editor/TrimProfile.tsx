"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Disclosure } from "@/ui/Disclosure/Disclosure";
import { inputClass } from "@/features/submit/Field";
import { fromField, toField, unitName } from "./distance-units";
import { indexAtKm } from "./model/detect";
import { formatDistance, formatElevation, type Units } from "./model/format";
import type { Side, View } from "./model/types";

export type TrimProfileProps = {
  view: View;
  units: Units;
  cursor: number | null;
  onCursor: (index: number | null) => void;
  /** A live change of one end, as a distance along the whole recording. */
  onTrimPreview: (to: { startKm?: number; endKm?: number }) => void;
  /** The change is finished: one undo step. */
  onTrimCommit: () => void;
  /** A position chosen on the chart, as an index of `view.full`. */
  onPick: (fullIndex: number) => void;
};

const W = 600;
const H = 120;
const BUCKETS = 300;
/** A pause this long after the last arrow key ends the change. */
const KEY_COMMIT_MS = 400;

/** The height range of each of `buckets` equal lengths of the route, so that no peak or dip is lost when drawing. */
export function downsample(cumKm: ArrayLike<number>, ele: ArrayLike<number>, buckets: number): { d: number; min: number; max: number }[] {
  const total = cumKm[cumKm.length - 1] || 1;
  const out: { d: number; min: number; max: number }[] = [];
  let bucket = -1;
  for (let i = 0; i < cumKm.length; i++) {
    const e = ele[i]!;
    if (Number.isNaN(e)) continue;
    const b = Math.min(buckets - 1, Math.floor((cumKm[i]! / total) * buckets));
    const last = out[out.length - 1];
    if (!last || b !== bucket) {
      bucket = b;
      out.push({ d: cumKm[i]!, min: e, max: e });
    } else {
      last.min = Math.min(last.min, e);
      last.max = Math.max(last.max, e);
    }
  }
  return out;
}

/** The chart's shapes, or null when too few points carry a height (the server's 80% rule, as in the numbers beside it). */
function shape(full: View["full"]) {
  const n = full.cumKm.length;
  let known = 0;
  for (let i = 0; i < n; i++) if (!Number.isNaN(full.ele[i]!)) known++;
  if (known < 2 || known < n * 0.8) return null;
  const rows = downsample(full.cumKm, full.ele, BUCKETS);
  const total = full.cumKm[n - 1] || 1;
  const min = Math.min(...rows.map((r) => r.min));
  const max = Math.max(...rows.map((r) => r.max));
  const at = (d: number, e: number) => `${((d / total) * W).toFixed(1)},${(H - 4 - ((e - min) / (max - min || 1)) * (H - 12)).toFixed(1)}`;
  const line = rows.flatMap((r) => (r.min === r.max ? [at(r.d, r.max)] : [at(r.d, r.min), at(r.d, r.max)])).join(" L");
  return { line: `M${line}`, area: `M0,${H} L${line} L${W},${H} Z`, min, max };
}

/** The view point showing a point of the whole recording; null when it is trimmed off. */
function viewIndexOf(view: View, k: number): number | null {
  if (k < view.trimInFull.start || k > view.trimInFull.end) return null;
  const src = view.full.srcIndex[k]!;
  let best: number | null = null;
  let gap = Infinity;
  // The nearest one, because point reduction leaves some recorded points out of the view.
  for (let i = 0; i < view.srcIndex.length; i++) {
    const s = view.srcIndex[i]!;
    if (s >= 0 && Math.abs(s - src) < gap) {
      gap = Math.abs(s - src);
      best = i;
    }
  }
  return best;
}

/** The height profile of the whole recording, with a handle at each end of the part that is kept. */
export function TrimProfile({ view, units, cursor, onCursor, onTrimPreview, onTrimCommit, onPick }: TrimProfileProps) {
  const { full, trimInFull } = view;
  const chart = useMemo(() => shape(full), [full]);
  const last = full.cumKm.length - 1;
  const total = full.cumKm[last] ?? 0;
  const pct = (km: number) => (total ? (km / total) * 100 : 0);
  const startKm = full.cumKm[trimInFull.start] ?? 0;
  const endKm = full.cumKm[trimInFull.end] ?? 0;
  const cursorSrc = cursor === null ? -1 : (view.srcIndex[cursor] ?? -1);
  const cursorAt = cursorSrc < 0 ? -1 : full.srcIndex.indexOf(cursorSrc);

  const plot = useRef<HTMLDivElement>(null);
  const dragging = useRef<Side | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unsaved = useRef(false);
  const commit = useRef(onTrimCommit);
  useEffect(() => {
    commit.current = onTrimCommit;
  });
  const flush = () => {
    clearTimeout(timer.current);
    if (!unsaved.current) return;
    unsaved.current = false;
    commit.current();
  };
  // Closing the editor part mid-change must not leave an uncommitted preview behind.
  const flushRef = useRef(flush);
  useEffect(() => () => flushRef.current(), []);

  /** Moves a handle to a point of the recording, keeping the start before the end. */
  const move = (side: Side, index: number) => {
    const from = side === "start" ? trimInFull.start : trimInFull.end;
    const to = side === "start" ? Math.max(0, Math.min(index, trimInFull.end - 1)) : Math.min(last, Math.max(index, trimInFull.start + 1));
    if (to === from) return;
    unsaved.current = true;
    onTrimPreview({ [`${side}Km`]: full.cumKm[to]! });
  };

  const onKey = (side: Side) => (e: KeyboardEvent) => {
    const now = side === "start" ? trimInFull.start : trimInFull.end;
    const small = e.shiftKey ? 1 : 0.1;
    const steps: Record<string, number> = { ArrowLeft: -small, ArrowDown: -small, ArrowRight: small, ArrowUp: small, PageDown: -5, PageUp: 5, Home: -Infinity, End: Infinity };
    const step = steps[e.key];
    if (step === undefined) return;
    e.preventDefault();
    let index = indexAtKm(full.cumKm, full.cumKm[now]! + step);
    // Points further apart than the step would leave the handle stuck, so always move at least one.
    if (index === now) index = now + Math.sign(step);
    move(side, index);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, KEY_COMMIT_MS);
  };

  const indexUnder = (clientX: number) => {
    const box = plot.current!.getBoundingClientRect();
    const share = box.width ? Math.min(1, Math.max(0, (clientX - box.left) / box.width)) : 0;
    return indexAtKm(full.cumKm, share * total);
  };

  const release = () => {
    if (!dragging.current) return;
    dragging.current = null;
    flush();
  };

  const handle = (side: Side, km: number) => (
    <div
      role="slider"
      tabIndex={0}
      aria-label={side === "start" ? "Start of route" : "End of route"}
      aria-valuemin={0}
      aria-valuemax={Math.round(total * 1000) / 1000}
      aria-valuenow={Math.round(km * 1000) / 1000}
      aria-valuetext={`${side === "start" ? "Start" : "End"} at ${formatDistance(km, units)} of ${formatDistance(total, units)}`}
      onKeyDown={onKey(side)}
      onBlur={flush}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        // Stops the browser selecting text while dragging, which also stops it focusing the handle, so focus it here.
        e.preventDefault();
        e.currentTarget.focus();
        // jsdom has no pointer capture.
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragging.current = side;
      }}
      onPointerMove={(e) => {
        if (dragging.current === side) move(side, indexUnder(e.clientX));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      // touch-none: without it a sideways drag on a phone scrolls the page and cancels the pointer.
      className="group absolute inset-y-0 flex w-11 -translate-x-1/2 cursor-ew-resize touch-none justify-center rounded-lg"
      style={{ left: `${pct(km)}%` }}
    >
      <span aria-hidden="true" className="h-full w-0.5 bg-foreground" />
      <span aria-hidden="true" className="absolute bottom-0 flex size-7 items-center justify-center rounded-full border-2 border-foreground bg-background text-xs font-bold group-focus-visible:bg-accent-subtle">
        {side === "start" ? "S" : "E"}
      </span>
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Side margin: half a handle hangs over each edge. */}
      <div className="relative mx-6">
        {/* Pointing at the chart is a shortcut; the handles and fields below do the same from a keyboard. */}
        <div
          ref={plot}
          data-testid="trim-plot"
          className="relative h-32 cursor-crosshair overflow-hidden rounded-lg border border-border bg-surface"
          onClick={(e) => onPick(indexUnder(e.clientX))}
          onPointerMove={(e) => onCursor(viewIndexOf(view, indexUnder(e.clientX)))}
          onPointerLeave={() => onCursor(null)}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" className="h-full w-full"
            aria-label={chart ? `Height along the route, from ${formatElevation(chart.min, units)} to ${formatElevation(chart.max, units)}` : "Length of the route"}>
            {chart ? (
              <>
                <path d={chart.area} className="fill-accent/20" />
                <path d={chart.line} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className="text-accent" />
              </>
            ) : (
              <rect x="0" y={H / 2 - 4} width={W} height="8" className="fill-accent/20" />
            )}
            <rect x="0" y="0" width={(pct(startKm) / 100) * W} height={H} className="fill-background/75" />
            <rect x={(pct(endKm) / 100) * W} y="0" width={((100 - pct(endKm)) / 100) * W} height={H} className="fill-background/75" />
            {cursorAt >= 0 ? <line data-testid="trim-cursor" x1={(pct(full.cumKm[cursorAt]!) / 100) * W} x2={(pct(full.cumKm[cursorAt]!) / 100) * W} y1="0" y2={H} stroke="currentColor" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" /> : null}
          </svg>
        </div>
        {handle("start", startKm)}
        {handle("end", endKm)}
      </div>
      {chart ? null : <p className="text-sm text-muted">This file has no height data. You can still trim by distance.</p>}
      <div className="grid grid-cols-2 gap-3">
        {(["start", "end"] as const).map((side) => (
          <KmField key={side} label={`${side === "start" ? "Start" : "End"} at (${unitName(units)})`} km={side === "start" ? startKm : endKm} units={units} maxKm={total}
            onSet={(km) => {
              move(side, indexAtKm(full.cumKm, km));
              flush();
            }} />
        ))}
      </div>
      <Disclosure summary="Show as table">
        <ProfileTable full={full} units={units} />
      </Disclosure>
    </div>
  );
}

/** A distance field that applies on Enter or on leaving it, so half-typed numbers do not move the route. */
function KmField({ label, km, units, maxKm, onSet }: { label: string; km: number; units: Units; maxKm: number; onSet: (km: number) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const apply = () => {
    if (draft === null) return;
    setDraft(null);
    // Unchanged text is the rounded value: applying it could nudge the end by a point.
    const next = draft === toField(km, units) ? null : fromField(draft, units, maxKm);
    if (next !== null) onSet(next);
  };
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <input id={id} type="number" inputMode="decimal" step="any" min="0" className={`${inputClass} w-full`} value={draft ?? toField(km, units)}
        onChange={(e) => setDraft(e.target.value)} onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === "Enter") apply();
        }} />
    </div>
  );
}

/** About ten evenly spaced rows of the whole recording. Built only when the profile changes. */
function ProfileTable({ full, units }: { full: View["full"]; units: Units }) {
  const rows = useMemo(() => {
    const total = full.cumKm[full.cumKm.length - 1] ?? 0;
    return [...new Set(Array.from({ length: 11 }, (_, i) => indexAtKm(full.cumKm, (total * i) / 10)))].filter((k) => k >= 0);
  }, [full]);
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr>
          <th scope="col" className="py-1 font-medium">Distance</th>
          <th scope="col" className="py-1 font-medium">Height</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((k) => (
          <tr key={k} className="border-t border-border">
            <td className="py-1">{formatDistance(full.cumKm[k]!, units)}</td>
            <td className="py-1">{Number.isNaN(full.ele[k]!) ? "Not recorded" : formatElevation(full.ele[k]!, units)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
