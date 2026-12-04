// The first screen: choose a file, or try the sample.

import { EDITOR_IMPORT_MAX_BYTES } from "@/lib/gpx/rules";
import type { EditorLinks } from "@/lib/gpx-editor-links";
import { Button } from "@/ui/Button/Button";
import { FileDrop } from "@/ui/FileDrop/FileDrop";
import { LoadingScreen, Skeleton } from "@/ui/Skeleton/Skeleton";

export type EmptyStateProps = {
  links: EditorLinks;
  /** True while a saved route is being looked for. The heading still shows, so the page is never blank. */
  restoring: boolean;
  busy: boolean;
  error: string | null;
  onFile: (file: File) => void;
  onSample: () => void;
};

/** The GPX file picker, used here and by "Import new GPX". */
export function GpxDrop({ busy, error, onFile }: Pick<EmptyStateProps, "busy" | "error" | "onFile">) {
  return <FileDrop accept=".gpx" maxBytes={EDITOR_IMPORT_MAX_BYTES} hint="A GPX file from your phone, GPS or riding app, up to 25 MB." busy={busy} error={error} onFile={onFile} />;
}

/** What the editor shows before a route is open. */
export function EmptyState({ links, restoring, busy, error, onFile, onSample }: EmptyStateProps) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-(--space-section) text-center">
      <h1 className="display-md">Tidy up your ride</h1>
      <p className="text-muted">Trim the start and end, keep your home private, add places and save a clean GPX file.</p>
      {restoring ? (
        <LoadingScreen>
          <Skeleton className="h-48 w-full rounded-3xl" />
        </LoadingScreen>
      ) : (
        <>
          <GpxDrop busy={busy} error={error} onFile={onFile} />
          <div>
            <Button variant="tertiary" disabled={busy} onClick={onSample}>Try a sample route</Button>
          </div>
        </>
      )}
      <p className="text-sm text-muted">
        Your file stays in this browser.{" "}
        <a href={links.privacy} className="inline-flex min-h-11 items-center underline underline-offset-4">Privacy</a>
      </p>
    </div>
  );
}
