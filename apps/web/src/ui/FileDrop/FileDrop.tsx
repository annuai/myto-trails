"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { Button } from "@/ui/Button/Button";

export type FileDropProps = { accept: string; maxBytes: number; hint: string; onFile: (file: File) => void; busy?: boolean; error?: string | null };

/** Whether a file matches an `accept` list (".gpx,application/gpx+xml,image/*"). */
function accepted(file: File, accept: string): boolean {
  const rules = accept.split(",").map((r) => r.trim().toLowerCase()).filter(Boolean);
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return rules.length === 0 || rules.some((r) => (r.startsWith(".") ? name.endsWith(r) : r.endsWith("/*") ? type.startsWith(r.slice(0, -1)) : type === r));
}

const megabytes = (bytes: number) => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;

/** One file, by dropping it or with the "Choose file" button. Wrong type and too large are refused here, before `onFile`. */
export function FileDrop({ accept, maxBytes, hint, onFile, busy = false, error }: FileDropProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const id = useId();
  const message = refused ?? error;

  function take(files: FileList | null) {
    const file = files?.[0];
    if (!file || busy) return;
    // Dropped files skip the input's `accept`, so check here as well.
    const extensions = accept.split(",").map((r) => r.trim()).filter((r) => r.startsWith("."));
    if (files.length > 1) return setRefused("Add one file at a time.");
    if (!accepted(file, accept)) return setRefused(extensions.length ? `That file type isn't supported. Choose a ${extensions.join(" or ")} file.` : "That file type isn't supported. Choose another file.");
    if (file.size > maxBytes) return setRefused(`That file is larger than ${megabytes(maxBytes)}. Choose a smaller file.`);
    setRefused(null);
    onFile(file);
  }

  // Without preventDefault on drag over and drop, the browser leaves the page to open the file.
  const stop = (e: DragEvent) => e.preventDefault();

  return (
    <div
      onDragEnter={(e) => { stop(e); if (!busy) setOver(true); }}
      onDragOver={(e) => { stop(e); if (!busy) setOver(true); }}
      // Moving over a child also fires "leave"; only leaving the whole box ends the drag state.
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { stop(e); setOver(false); take(e.dataTransfer.files); }}
      data-dragging={over || undefined}
      className={`flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed p-8 text-center ${over ? "border-accent bg-accent-subtle" : "border-muted bg-surface"}`}
    >
      <p className="font-medium">{over ? "Release to add the file" : "Drop a file here"}</p>
      <Button variant="primary" loading={busy} onClick={() => input.current?.click()} aria-describedby={message ? `${id}-hint ${id}-error` : `${id}-hint`}>
        Choose file
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        disabled={busy}
        onChange={(e) => {
          take(e.target.files);
          // Cleared so that choosing the same file again (after fixing it) still fires a change.
          e.target.value = "";
        }}
      />
      <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p>
      {busy ? <p role="status" className="text-sm">Checking your file…</p> : null}
      {message && !busy ? (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-2 text-sm font-medium text-status-stop">
          <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-1 size-4 shrink-0"><rect x="2" y="2" width="12" height="12" fill="currentColor" /></svg>
          <span>{message}</span>
        </p>
      ) : null}
    </div>
  );
}
