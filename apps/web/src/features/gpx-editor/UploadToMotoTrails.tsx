"use client";

// "Upload to Moto Trails": checks the route against the server's rules and the rider's privacy, then hands it to "Submit a
// trail" in a new tab (./handoff). Choices made here change the uploaded file only.

import { useEffect, useRef, useState } from "react";
import { readiness, type ReadinessIssue } from "@/lib/gpx/rules";
import { trackEditorAction } from "@/lib/analytics";
import type { EditorLinks } from "@/lib/gpx-editor-links";
import { Button, buttonClass } from "@/ui/Button/Button";
import { Dialog } from "@/ui/Dialog/Dialog";
import { downloadGpx } from "./download";
import { newHandoffId, startHandoff, type Handoff } from "./handoff";
import { deletePlace, hideEnds } from "./model/edits";
import { fileName, handoffGpx } from "./model/export";
import type { Snapshot } from "./model/types";
import { buildView } from "./model/view";
import { exposedPlaces, shownEnds } from "./privacy";

const HIDE_KM = 0.5;

export type UploadToMotoTrailsProps = {
  /** The route as it is now; `handoffGpx(snapshot)` is the file to send. */
  snapshot: Snapshot;
  /** `links.handoff` receives the file; `links.mainOrigin` is the only origin to talk to. */
  links: EditorLinks;
  /** Shows a short message (a toast). */
  onNotice: (message: string, tone?: "success" | "error") => void;
  /** Records an undo step, so a privacy trim made here also shows in the editor. Without it only the upload is trimmed. */
  commit?: (next: Snapshot) => void;
};

type Stage =
  | { kind: "unready"; issues: ReadinessIssue[] }
  | { kind: "check"; draft: Snapshot; tooShort?: boolean }
  | { kind: "waiting" | "failed"; draft: Snapshot }
  | { kind: "blocked"; draft: Snapshot; url: string };

const TITLES: Record<Stage["kind"], string> = {
  unready: "Not ready to upload yet",
  check: "Check before you upload",
  waiting: "Sending your route",
  failed: "Moto Trails didn't receive the route",
  blocked: "Your browser blocked the new tab",
};

/** The server's upload rules, applied to the exact file that would be sent. */
function problems(draft: Snapshot): ReadinessIssue[] {
  const view = buildView(draft);
  return readiness({ lat: view.lat, lon: view.lon, bytes: new TextEncoder().encode(handoffGpx(draft)).length });
}

function needsCheck(draft: Snapshot): boolean {
  const ends = shownEnds(draft);
  return ends.start || ends.end || exposedPlaces(draft).length > 0;
}

/** The upload button in the editor's header (bottom bar on small screens). */
export function UploadToMotoTrails({ snapshot, links, onNotice, commit }: UploadToMotoTrailsProps) {
  const [stage, setStage] = useState<Stage | null>(null);
  const handoff = useRef<Handoff | null>(null);
  const stop = () => {
    handoff.current?.cancel();
    handoff.current = null;
  };
  // The answer can arrive after the editor has re-rendered, so the latest callback is kept.
  const notice = useRef(onNotice);
  useEffect(() => {
    notice.current = onNotice;
  });
  useEffect(() => () => handoff.current?.cancel(), []);

  /** Must run inside a click: it opens the new tab. */
  function send(draft: Snapshot) {
    const issues = problems(draft);
    if (issues.length) return setStage({ kind: "unready", issues });
    stop();
    const current = startHandoff(links, { id: newHandoffId(), name: fileName(draft.edits.name), gpx: handoffGpx(draft) });
    handoff.current = current;
    setStage(current.status === "opened" ? { kind: "waiting", draft } : { kind: "blocked", draft, url: current.url });
    void current.done.then((result) => {
      if (handoff.current !== current) return;
      handoff.current = null;
      if (result === "timeout") return setStage({ kind: "failed", draft });
      setStage(null);
      trackEditorAction("handoff");
      notice.current("Sent to Moto Trails. Carry on in the new tab.");
    });
  }

  function start() {
    const issues = problems(snapshot);
    if (issues.length) setStage({ kind: "unready", issues });
    else if (needsCheck(snapshot)) setStage({ kind: "check", draft: snapshot });
    else send(snapshot);
  }

  function trim(draft: Snapshot) {
    const ends = shownEnds(draft);
    const hide = { startKm: ends.start ? HIDE_KM : undefined, endKm: ends.end ? HIDE_KM : undefined };
    const next = hideEnds(draft, hide);
    if (next === draft) return setStage({ kind: "check", draft, tooShort: true });
    // From the editor's route, not the draft: a place left out of this upload stays in the editor.
    commit?.(hideEnds(snapshot, hide));
    // Trimming can leave a place behind near the old end, which needs its own decision before anything is sent.
    if (exposedPlaces(next).length) setStage({ kind: "check", draft: next });
    else send(next);
  }

  function download(draft: Snapshot) {
    stop();
    const name = fileName(draft.edits.name);
    downloadGpx(name, handoffGpx(draft));
    setStage(null);
    notice.current(`Saved ${name}. Add it on Submit a trail.`);
  }

  function close() {
    // While waiting, closing only hides the message. A blocked upload is given up.
    if (stage?.kind === "blocked") stop();
    setStage(null);
  }

  const ends = stage?.kind === "check" ? shownEnds(stage.draft) : null;
  const exposed = stage?.kind === "check" ? exposedPlaces(stage.draft) : [];
  const untrimmed = ends !== null && (ends.start || ends.end);

  return (
    <>
      <Button variant="primary" size="md" onClick={start}>Upload to Moto Trails</Button>
      <Dialog
        open={stage !== null}
        onClose={close}
        title={stage ? TITLES[stage.kind] : ""}
        actions={
          stage ? (
            <>
              <Button variant="tertiary" onClick={close}>{stage.kind === "check" || stage.kind === "blocked" ? "Cancel" : "Close"}</Button>
              {stage.kind === "check" ? (
                <>
                  {untrimmed && !stage.tooShort ? (
                    <Button variant="primary" onClick={() => trim(stage.draft)}>
                      {ends.start && ends.end ? "Trim 500 m each end" : ends.start ? "Trim 500 m off the start" : "Trim 500 m off the end"}
                    </Button>
                  ) : null}
                  <Button variant={untrimmed && !stage.tooShort ? "secondary" : "primary"} onClick={() => send(stage.draft)}>
                    {untrimmed || exposed.length ? "Upload as is" : "Upload"}
                  </Button>
                </>
              ) : null}
              {stage.kind === "waiting" || stage.kind === "blocked" ? <Button variant="secondary" onClick={() => download(stage.draft)}>Download instead</Button> : null}
              {stage.kind === "failed" ? (
                <>
                  <Button variant="secondary" onClick={() => download(stage.draft)}>Download instead</Button>
                  <Button variant="primary" onClick={() => send(stage.draft)}>Try again</Button>
                </>
              ) : null}
            </>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          {stage?.kind === "unready" ? (
            <ul className="flex list-disc flex-col gap-2 pl-5">
              {stage.issues.map((issue) => (
                <li key={issue.message}>{issue.message}</li>
              ))}
            </ul>
          ) : null}
          {untrimmed ? (
            <p>
              {ends.start && ends.end ? "Your route still starts and ends where the recording did." : `Your route still ${ends.start ? "starts" : "ends"} where the recording did.`} If that is your home, trim it before you share it.
            </p>
          ) : null}
          {stage?.kind === "check" && stage.tooShort ? <p role="alert" className="font-medium text-status-stop">The route is too short to trim 500 m. Close this and trim less under &quot;Start and end&quot;.</p> : null}
          {stage?.kind === "check" && exposed.length ? (
            <>
              <p>These places are near where your recording started or stopped, away from the route you&apos;re sharing. They can show where that was.</p>
              <ul className="flex flex-col gap-3">
                {exposed.map((place) => (
                  <li key={place.id} className="flex flex-col items-start gap-1 border-l-4 border-status-caution pl-3">
                    <span id={`gpx-exposed-${place.id}`} className="font-medium">{place.name}</span>
                    <Button variant="secondary" size="sm" aria-describedby={`gpx-exposed-${place.id}`} onClick={() => setStage({ ...stage, draft: deletePlace(stage.draft, place.id) })}>
                      Leave it out of the upload
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {stage?.kind === "check" && !untrimmed && !exposed.length ? <p role="status">Your upload is ready to send.</p> : null}
          {stage?.kind === "waiting" ? <p role="status">Moto Trails opened in a new tab. Keep this tab open until your route arrives.</p> : null}
          {stage?.kind === "blocked" ? (
            <>
              <p>Open Moto Trails with this link and keep this tab open: your route is sent from here.</p>
              {/* rel="opener": without it the new tab cannot ask this one for the file. */}
              <a href={stage.url} target="_blank" rel="opener" className={buttonClass("primary")}>Open Moto Trails</a>
            </>
          ) : null}
          {stage?.kind === "failed" ? (
            <p role="alert">
              Try again, or download the file and add it on <a href={links.submit} target="_blank" rel="noopener" className="text-accent underline underline-offset-4">Submit a trail</a>.
            </p>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
