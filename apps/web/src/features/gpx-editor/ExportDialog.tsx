// Saves the edited route as a new GPX file on the rider's device.

import { useId, useState, type FormEvent } from "react";
import { inputClass } from "@/features/submit/Field";
import { Button } from "@/ui/Button/Button";
import { Dialog } from "@/ui/Dialog/Dialog";
import { fileName, toGpx } from "./model/export";
import type { Snapshot } from "./model/types";
import { buildView } from "./model/view";
import { downloadGpx } from "./download";

export type ExportDialogProps = { open: boolean; onClose: () => void; snapshot: Snapshot; onDownloaded: (name: string) => void };

/** Mounted only while open, so the fields start fresh from the current route each time. */
export function ExportDialog(props: ExportDialogProps) {
  return props.open ? <ExportForm {...props} /> : null;
}

function ExportForm({ onClose, snapshot, onDownloaded }: ExportDialogProps) {
  const id = useId();
  const view = buildView(snapshot);
  const timed = view.time.some((t) => !Number.isNaN(t));
  const [name, setName] = useState(() => fileName(snapshot.edits.name));
  const [keepTime, setKeepTime] = useState(true);
  const [includePlaces, setIncludePlaces] = useState(true);

  function submit(e: FormEvent) {
    e.preventDefault();
    const file = fileName(name.trim().replace(/\.gpx$/i, ""));
    downloadGpx(file, toGpx(snapshot, { keepTime, includePlaces }));
    onDownloaded(file);
    onClose();
  }

  // Each choice appears only when the route has something for it to act on.
  return (
    <Dialog
      open
      onClose={onClose}
      title="Export GPX"
      actions={
        <>
          <Button variant="tertiary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={id}>Download</Button>
        </>
      }
    >
      <form id={id} onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          File name
          <input value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} font-normal`} />
        </label>
        {timed && snapshot.edits.reversed ? <p className="text-sm text-muted">Dates and times are left out, because the route is reversed.</p> : null}
        {timed && !snapshot.edits.reversed ? (
          <div>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked={keepTime} onChange={(e) => setKeepTime(e.target.checked)} aria-describedby={`${id}-time`} className="size-5" />
              Keep timestamps
            </label>
            <p id={`${id}-time`} className="text-sm text-muted">They show when you were where. Turn this off before sharing the file.</p>
          </div>
        ) : null}
        {view.places.length ? (
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={includePlaces} onChange={(e) => setIncludePlaces(e.target.checked)} className="size-5" />
            Include places
          </label>
        ) : null}
      </form>
    </Dialog>
  );
}
