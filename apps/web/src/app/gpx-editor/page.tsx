// The GPX editor. The page is static: everything happens in the browser.

import type { Metadata } from "next";
import { GpxEditor } from "@/features/gpx-editor/GpxEditor";
import { editorLinks } from "@/lib/gpx-editor-links";

export const metadata: Metadata = {
  title: "GPX editor",
  description: "Trim a ride recording, keep your home private, add places and save a clean GPX file. Free, and your file stays in your browser.",
  alternates: { canonical: editorLinks(process.env).editor },
};

export default function GpxEditorPage() {
  return <GpxEditor links={editorLinks(process.env)} />;
}
