// The panel beside the map: the route's name and numbers, then one section per job, the common ones first.

import { Button } from "@/ui/Button/Button";
import { DataPair } from "@/ui/DataPair/DataPair";
import { Notice } from "@/ui/Notice/Notice";
import { inputClass } from "@/features/submit/Field";
import { rename } from "./model/edits";
import { formatDistance, formatElevation } from "./model/format";
import { stats } from "./model/view";
import { MoreTools, type MoreToolsProps } from "./MoreTools";
import { PlacesSection } from "./PlacesSection";
import { ReadinessCheck } from "./ReadinessCheck";
import { StartEndSection } from "./StartEndSection";
import type { Pick } from "./interaction";

/** Something worth saying about how this route was opened. */
export type SheetNotice = { kind: "restored" } | { kind: "joined"; parts: number };

export type EditorSheetProps = Omit<MoreToolsProps, "pick"> & {
  cursor: number | null;
  onCursor: (index: number | null) => void;
  /** Shows a change without recording it yet (a drag, typing). */
  preview: (next: MoreToolsProps["snapshot"]) => void;
  /** Records the previewed change as one undo step. */
  onTrimCommit: () => void;
  pendingPlace: Pick | null;
  clearPending: () => void;
  toolPick: Pick | null;
  notice: SheetNotice | null;
  onDismissNotice: () => void;
  onStartOver: () => void;
};

/** The editor's controls. */
export function EditorSheet({ snapshot, view, units, cursor, onCursor, commit, preview, onTrimCommit, mapMode, setMapMode, pendingPlace, clearPending, toolPick, notice, onDismissNotice, onStartOver }: EditorSheetProps) {
  const s = stats(view);
  const height = (metres: number | null) => (metres === null ? "Not recorded" : formatElevation(metres, units));
  return (
    <div className="flex flex-col gap-6 p-4">
      {notice ? (
        <Notice tone="info" title={notice.kind === "restored" ? "Picked up where you left off" : `${notice.parts} separate parts joined into one route`}>
          <p className="text-sm">{notice.kind === "restored" ? "This route was saved in this browser." : "Check the line on the map. Cut or trim anything that shouldn't be there."}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {notice.kind === "restored" ? <Button variant="tertiary" size="sm" onClick={onStartOver}>Start over</Button> : null}
            <Button variant="tertiary" size="sm" onClick={onDismissNotice}>OK</Button>
          </div>
        </Notice>
      ) : null}
      <label className="flex flex-col gap-1 text-sm font-medium">
        Route name
        <input
          value={snapshot.edits.name}
          maxLength={120}
          // Typing is previewed and recorded on leaving the field, so one undo takes back the whole rename.
          onChange={(e) => preview(rename(snapshot, e.target.value))}
          onBlur={onTrimCommit}
          onKeyDown={(e) => {
            if (e.key === "Enter") onTrimCommit();
          }}
          className={`${inputClass} text-base font-normal`}
        />
      </label>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <DataPair label="Distance">{formatDistance(s.distanceKm, units)}</DataPair>
        <DataPair label="Climb">{height(s.gainM)}</DataPair>
        <DataPair label="Descent">{height(s.lossM)}</DataPair>
        <DataPair label="Highest point">{height(s.maxM)}</DataPair>
      </dl>
      <div className="border-t border-border pt-6">
        <StartEndSection
          snapshot={snapshot}
          view={view}
          units={units}
          cursor={cursor}
          onCursor={onCursor}
          commit={commit}
          preview={preview}
          onTrimCommit={onTrimCommit}
          mapMode={mapMode}
          setMapMode={setMapMode}
        />
      </div>
      <div className="border-t border-border pt-6">
        <PlacesSection snapshot={snapshot} view={view} units={units} commit={commit} mapMode={mapMode} setMapMode={setMapMode} pendingPlace={pendingPlace} clearPending={clearPending} />
      </div>
      <div className="border-t border-border pt-6">
        <ReadinessCheck snapshot={snapshot} />
      </div>
      <MoreTools snapshot={snapshot} view={view} units={units} commit={commit} mapMode={mapMode} setMapMode={setMapMode} pick={toolPick} />
    </div>
  );
}
