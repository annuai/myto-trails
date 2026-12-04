// Parses GPX text away from the page, so the page stays responsive. See import.ts.

import { parseGpx } from "@/lib/gpx/parse";
import { EDITOR_MAX_TAGS } from "@/lib/gpx/rules";

addEventListener("message", (e: MessageEvent<string>) => {
  postMessage(parseGpx(e.data, { maxTags: EDITOR_MAX_TAGS }));
});
