"use client";

// The editor: holds the route and its undo history, what a map click means, and which screen shows.

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { trackEditorAction } from "@/lib/analytics";
import type { EditorLinks } from "@/lib/gpx-editor-links";
import { Button } from "@/ui/Button/Button";
import { Dialog } from "@/ui/Dialog/Dialog";
import { Toast } from "@/ui/Toast/Toast";
import { EditorHeader } from "./EditorHeader";
import { EditorMap } from "./EditorMap";
import { EditorSheet, type SheetNotice } from "./EditorSheet";
import { EmptyState, GpxDrop } from "./EmptyState";
import { ExportDialog } from "./ExportDialog";
import { readGpxFile } from "./import";
import type { MapMode, Pick } from "./interaction";
import { initialSnapshot, movePlace, setEndAt, setStartAt } from "./model/edits";
import { historyReducer, initHistory, type HistoryAction } from "./model/history";
import type { History, Snapshot } from "./model/types";
import { buildView } from "./model/view";
import { sessionStore, type SessionStore } from "./session-store";
import { UploadToMotoTrails } from "./UploadToMotoTrails";
import { useUnits } from "./units-store";

const SAMPLE_URL = "/gpx-editor/sample.gpx";
const SAMPLE_FAILED = "The sample route couldn't load. Check your connection and try again.";

/** The model's history, or none while no route is open. */
function reducer(history: History | null, action: HistoryAction | { type: "close" }): History | null {
  if (action.type === "close") return null;
  if (history) return historyReducer(history, action);
  return action.type === "reset" ? initHistory(action.snapshot) : null;
}

/** Fields with their own text undo, which the page must leave alone. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !["button", "checkbox", "radio", "range", "submit", "reset", "file"].includes(target.type);
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
}

type Message = { text: string; tone: "success" | "error"; id: number };
type OpenDialog = "export" | "import" | "clear" | "help" | null;

/** The whole GPX editor. `store` keeps the work across refreshes (tests pass their own). */
export function GpxEditor({ links, store = sessionStore }: { links: EditorLinks; store?: SessionStore }) {
  const [history, dispatch] = useReducer(reducer, null);
  const [restoring, setRestoring] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<SheetNotice | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [mapMode, setMapMode] = useState<MapMode>("idle");
  const [pendingPlace, setPendingPlace] = useState<Pick | null>(null);
  const [toolPick, setToolPick] = useState<Pick | null>(null);
  // Goes up for each newly opened route, which is the only time the map refits itself.
  const [fitKey, setFitKey] = useState(0);
  // Only the newest import counts: a slow file must not replace one chosen after it, or return after a clear.
  const latest = useRef(0);
  const mapArea = useRef<HTMLDivElement>(null);
  const [units, setUnits] = useUnits();

  const snapshot = history?.present ?? null;
  const view = snapshot ? buildView(snapshot) : null;
  const open = history !== null;
  // An edit can shorten the route under the cursor.
  const shownCursor = cursor !== null && view && cursor < view.lat.length ? cursor : null;

  const say = useCallback((text: string, tone: Message["tone"] = "success") => setMessage((m) => ({ text, tone, id: (m?.id ?? 0) + 1 })), []);
  const commit = useCallback((next: Snapshot) => dispatch({ type: "commit", snapshot: next }), []);
  const preview = useCallback((next: Snapshot) => dispatch({ type: "replace", snapshot: next }), []);
  const onTrimCommit = useCallback(() => dispatch({ type: "commit" }), []);
  const step = useCallback((type: "undo" | "redo") => {
    dispatch({ type });
    // A spot chosen for a tool points into the route as it was.
    setToolPick(null);
  }, []);

  const resetInteraction = () => {
    setCursor(null);
    setMapMode("idle");
    setPendingPlace(null);
    setToolPick(null);
  };

  useEffect(() => {
    let cancelled = false;
    void store
      .load()
      .catch(() => null)
      .then((saved) => {
        if (cancelled) return;
        if (saved) {
          dispatch({ type: "reset", snapshot: saved });
          setFitKey((k) => k + 1);
          setNotice({ kind: "restored" });
        }
        setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, [store]);

  useEffect(() => {
    if (snapshot) store.save(snapshot);
  }, [snapshot, store]);

  // The last change may still be waiting to be saved when the page is closed or put in the background.
  useEffect(() => {
    const flush = () => void store.flush();
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [store]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") return setMapMode("idle");
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "z") return;
      // Behind an open dialog the route must not change.
      if (typing(e.target) || (e.target instanceof Element && e.target.closest("dialog"))) return;
      e.preventDefault();
      step(e.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step]);

  // On a small screen the buttons that start a map selection sit below the map, so bring the map into sight.
  useEffect(() => {
    if (mapMode !== "idle") mapArea.current?.scrollIntoView?.({ block: "nearest" });
  }, [mapMode]);

  async function openFile(get: () => Promise<File>, action: "import" | "sample", failed?: string) {
    const mine = ++latest.current;
    setBusy(true);
    setError(null);
    let result: Awaited<ReturnType<typeof readGpxFile>>;
    try {
      result = await readGpxFile(await get());
    } catch {
      result = { ok: false, message: failed ?? "The file couldn't be read. Choose it again." };
    }
    if (mine !== latest.current) return;
    setBusy(false);
    if (!result.ok) return setError(result.message);
    trackEditorAction(action);
    dispatch({ type: "reset", snapshot: initialSnapshot(result.source, result.places) });
    setFitKey((k) => k + 1);
    resetInteraction();
    setNotice(result.segments > 1 ? { kind: "joined", parts: result.segments } : null);
    setDialog(null);
  }

  const onFile = (file: File) => void openFile(async () => file, "import");
  const onSample = () =>
    void openFile(async () => {
      const response = await fetch(SAMPLE_URL);
      if (!response.ok) throw new Error(String(response.status));
      return new File([await response.text()], "sample.gpx", { type: "application/gpx+xml" });
    }, "sample", SAMPLE_FAILED);

  const closeDialog = () => {
    // Leaving the import dialog abandons a file still being read.
    if (dialog === "import") {
      latest.current++;
      setBusy(false);
      setError(null);
    }
    setDialog(null);
  };

  function clear() {
    latest.current++;
    void store.clear();
    dispatch({ type: "close" });
    resetInteraction();
    setNotice(null);
    setError(null);
    setBusy(false);
    setDialog(null);
    say("Cleared from this device");
  }

  function onPick(pick: Pick) {
    if (!snapshot) return;
    if (mapMode === "idle") return setCursor(pick.index);
    if (mapMode === "pick-start" || mapMode === "pick-end") {
      const next = mapMode === "pick-start" ? setStartAt(snapshot, pick.index) : setEndAt(snapshot, pick.index);
      // A refused change returns the same route: say why nothing happened.
      if (next === snapshot) say(mapMode === "pick-start" ? "The start didn't move. Choose a point before the end." : "The end didn't move. Choose a point after the start.", "error");
      else commit(next);
    } else if (mapMode === "add-place") setPendingPlace(pick);
    else setToolPick(pick);
    setMapMode("idle");
  }

  const canUndo = !!history && (history.past.length > 0 || !!history.pending);
  const canRedo = !!history && history.future.length > 0;

  return (
    // data-ph-block: session replay must never capture someone's route.
    <div data-ph-block className={`flex flex-1 flex-col ${open ? "max-lg:pb-20 lg:h-svh lg:flex-none lg:overflow-hidden" : ""}`}>
      <EditorHeader
        links={links}
        tools={
          snapshot
            ? {
                canUndo,
                canRedo,
                onUndo: () => step("undo"),
                onRedo: () => step("redo"),
                onImport: () => {
                  setError(null);
                  setDialog("import");
                },
                onClear: () => setDialog("clear"),
                onHelp: () => setDialog("help"),
                units,
                onUnits: setUnits,
                onExport: () => {
                  onTrimCommit();
                  setDialog("export");
                },
                upload: <UploadToMotoTrails snapshot={snapshot} links={links} onNotice={say} commit={commit} />,
              }
            : undefined
        }
      />

      {snapshot && view ? (
        <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
          <section aria-label="Route details" className="lg:w-2/5 lg:overflow-y-auto lg:border-r lg:border-border">
            <EditorSheet
              snapshot={snapshot}
              view={view}
              units={units}
              cursor={shownCursor}
              onCursor={setCursor}
              commit={commit}
              preview={preview}
              onTrimCommit={onTrimCommit}
              mapMode={mapMode}
              setMapMode={setMapMode}
              pendingPlace={pendingPlace}
              clearPending={() => setPendingPlace(null)}
              toolPick={toolPick}
              notice={notice}
              onDismissNotice={() => setNotice(null)}
              onStartOver={() => setDialog("clear")}
            />
          </section>
          {/* Above the panel on small screens, beside it on large ones. */}
          <div ref={mapArea} className="editor-map flex flex-col max-lg:order-first lg:w-3/5">
            {mapMode !== "idle" ? (
              // Touch screens have no Esc key.
              <div className="flex justify-end border-b border-border bg-surface px-3 py-1">
                <Button variant="tertiary" size="sm" onClick={() => setMapMode("idle")}>Cancel selection</Button>
              </div>
            ) : null}
            <div className="relative min-h-0 flex-1">
              <EditorMap
                view={view}
                cursor={shownCursor}
                mode={mapMode}
                onPick={onPick}
                onPlaceMove={(id, to) => commit(movePlace(snapshot, id, to))}
                onCursor={setCursor}
                fitKey={fitKey}
              />
            </div>
          </div>
        </div>
      ) : (
        <EmptyState links={links} restoring={restoring} busy={busy} error={error} onFile={onFile} onSample={onSample} />
      )}

      {snapshot ? <ExportDialog open={dialog === "export"} onClose={closeDialog} snapshot={snapshot} onDownloaded={(name) => {
        trackEditorAction("export");
        say(`Saved ${name}`);
      }} /> : null}
      <Dialog open={dialog === "import"} onClose={closeDialog} title="Import new GPX" actions={<Button variant="tertiary" onClick={closeDialog}>Cancel</Button>}>
        <div className="flex flex-col gap-3">
          <p className="text-sm">This replaces the route you&apos;re editing. Export it first if you want to keep your changes.</p>
          <GpxDrop busy={busy} error={error} onFile={onFile} />
        </div>
      </Dialog>
      <Dialog
        open={dialog === "clear"}
        onClose={closeDialog}
        title="Clear from this device?"
        actions={
          <>
            <Button variant="tertiary" onClick={closeDialog}>Keep it</Button>
            <Button variant="destructive" onClick={clear}>Clear route</Button>
          </>
        }
      >
        <p className="text-sm">The route and your changes are removed from this browser. This can&apos;t be undone. Your original file is not touched.</p>
      </Dialog>
      <Dialog open={dialog === "help"} onClose={closeDialog} title="Help" actions={<Button variant="primary" onClick={closeDialog}>Close</Button>}>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
          <li>Trim the ride under &quot;Start and end&quot;. You can also choose where it starts and ends on the map.</li>
          <li>Hide your home by cutting a short length from either end before you share the file.</li>
          <li>Add places such as fuel stops and viewpoints.</li>
          <li>Undo with Ctrl or Cmd + Z. Add Shift to redo.</li>
          <li>Export saves a new file. Your original file is never changed.</li>
          <li>Your work is kept in this browser for 7 days. Nothing is sent unless you upload it.</li>
        </ul>
      </Dialog>
      <Toast message={message?.text ?? null} tone={message?.tone} id={message?.id} onDismiss={() => setMessage(null)} />
    </div>
  );
}
