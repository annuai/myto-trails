"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Chooses what surrounds a page: the site's header and footer, or the bare workspace of the GPX editor. By route segment, not
 * address, because on its own host the editor is served at "/".
 */
export function SiteChrome({ site, workspace }: { site: ReactNode; workspace: ReactNode }) {
  return useSelectedLayoutSegment() === "gpx-editor" ? workspace : site;
}
