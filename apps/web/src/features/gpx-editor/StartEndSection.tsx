"use client";

import { useId, useMemo, useState } from "react";
import { Button } from "@/ui/Button/Button";
import { Notice } from "@/ui/Notice/Notice";
import type { MapMode } from "./interaction";
import { detectEndDrift } from "./model/detect";
import { hideEnds, setEndAt, setStartAt, setTrim } from "./model/edits";
import { formatDistance, type Units } from "./model/format";
import type { Side, Snapshot, View } from "./model/types";
import { TrimProfile } from "./TrimProfile";

export type StartEndSectionProps = {
  snapshot: Snapshot;
  view: View;
  units: Units;
  cursor: number | null;
  onCursor: (index: number | null) => void;
  commit: (next: Snapshot) => void;
  preview: (next: Snapshot) => void;
  onTrimCommit: () => void;
  mapMode: MapMode;
  setMapMode: (mode: MapMode) => void;
};

const PRIVACY_KM = [0.5, 1, 2];

/** Where the route begins and ends: drag, type, pick on the map, tidy GPS wander, or hide the parts near home. */
export function StartEndSection({ snapshot, view, units, cursor, onCursor, commit, preview, onTrimCommit, mapMode, setMapMode }: StartEndSectionProps) {
  const headingId = useId();
  const drift = useMemo(() => detectEndDrift(view), [view]);
  // Held with its recording, so a choice made on one file is never applied to the next.
  const [chosen, setChosen] = useState<{ full: View["full"]; index: number } | null>(null);
  const picked = chosen && chosen.full === view.full ? chosen.index : null;
  const [privacy, setPrivacy] = useState("");

  /** A refused change returns the same snapshot, which must not become an undo step. */
  const apply = (next: Snapshot) => {
    if (next !== snapshot) commit(next);
  };
  const setAt = (side: Side, fullIndex: number) => {
    const km = view.full.cumKm[fullIndex]!;
    apply(setTrim(snapshot, side === "start" ? { startKm: km } : { endKm: km }));
    setChosen(null);
  };
  const hide = (km: number) => {
    const next = hideEnds(snapshot, { startKm: km, endKm: km });
    apply(next);
    setPrivacy(next === snapshot ? "This ride is too short to hide that much." : `Hid ${formatDistance(km, units)} at each end. Undo brings it back.`);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div>
        <h2 id={headingId} className="text-lg font-semibold">Start and end</h2>
        <p className="text-sm text-muted">Drag the S and E handles to cut off what you don&apos;t want.</p>
      </div>

      {drift.start || drift.end ? (
        <Notice tone="caution" title="The GPS wandered while you were stopped">
          <div className="flex flex-wrap gap-2">
            {drift.start ? (
              <Button variant="secondary" size="sm" onClick={() => apply(setStartAt(snapshot, drift.start!.toIndex))}>
                Tidy the start ({formatDistance(drift.start.km, units)})
              </Button>
            ) : null}
            {drift.end ? (
              <Button variant="secondary" size="sm" onClick={() => apply(setEndAt(snapshot, drift.end!.fromIndex))}>
                Tidy the end ({formatDistance(drift.end.km, units)})
              </Button>
            ) : null}
          </div>
        </Notice>
      ) : null}

      <TrimProfile view={view} units={units} cursor={cursor} onCursor={onCursor} onTrimCommit={onTrimCommit}
        onTrimPreview={(to) => {
          const next = setTrim(snapshot, to);
          if (next !== snapshot) preview(next);
        }}
        onPick={(index) => {
          if (mapMode === "pick-start" || mapMode === "pick-end") {
            setAt(mapMode === "pick-start" ? "start" : "end", index);
            setMapMode("idle");
          } else setChosen({ full: view.full, index });
        }} />

      {picked !== null ? (
        <div role="group" aria-label="Chosen point" className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">At {formatDistance(view.full.cumKm[picked]!, units)}</p>
          <Button variant="secondary" size="sm" onClick={() => setAt("start", picked)}>Start here</Button>
          <Button variant="secondary" size="sm" onClick={() => setAt("end", picked)}>End here</Button>
          <Button variant="tertiary" size="sm" onClick={() => setChosen(null)}>Cancel</Button>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {(["start", "end"] as const).map((side) => {
          const mode: MapMode = `pick-${side}`;
          const active = mapMode === mode;
          return (
            <Button key={side} variant="secondary" size="sm" onClick={() => setMapMode(active ? "idle" : mode)}>
              {active ? `Cancel setting the ${side}` : `Set ${side} on map`}
            </Button>
          );
        })}
      </div>

      <div role="group" aria-label="Starts at home?" className="flex flex-col gap-2">
        <div>
          <p className="text-sm font-medium">Starts at home?</p>
          <p className="text-sm text-muted">Hide this much at both ends, so others can&apos;t see where you live.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {PRIVACY_KM.map((km) => (
            <Button key={km} variant="secondary" size="sm" onClick={() => hide(km)}>{formatDistance(km, units)}</Button>
          ))}
        </div>
        <p role="status" className="text-sm">{privacy}</p>
      </div>
    </section>
  );
}
