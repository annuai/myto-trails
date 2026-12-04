// Says whether the route would be accepted as a trail upload, and what to fix if not.

import { useDeferredValue, useMemo } from "react";
import { readiness } from "@/lib/gpx/rules";
import { Notice } from "@/ui/Notice/Notice";
import { estimateBytes } from "./model/export";
import type { Snapshot } from "./model/types";
import { buildView } from "./model/view";

/** The server's upload rules, applied to the file an upload would send (places in, times out). */
export function ReadinessCheck({ snapshot }: { snapshot: Snapshot }) {
  // Deferred: measuring a long route must not make a trim drag stutter.
  const current = useDeferredValue(snapshot);
  const issues = useMemo(() => {
    const view = buildView(current);
    return readiness({ lat: view.lat, lon: view.lon, bytes: estimateBytes(current, { keepTime: false, includePlaces: true }) });
  }, [current]);

  return (
    <section aria-labelledby="gpx-ready-heading" className="flex flex-col gap-3">
      <h2 id="gpx-ready-heading" className="text-lg font-semibold">Ready for Moto Trails</h2>
      {issues.length === 0 ? (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-status-good">
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0"><path d="M2 8.5 6 12.5 14 3.5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
          Ready to upload
        </p>
      ) : (
        <Notice tone="caution" title="Not ready to upload yet">
          <ul className="flex flex-col gap-1 text-sm">
            {issues.map((issue) => (
              <li key={issue.message}>{issue.message}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted">You can still export your file.</p>
        </Notice>
      )}
    </section>
  );
}
