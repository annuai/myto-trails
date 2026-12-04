// Receives a route sent from the GPX editor. No sign-in wall: the file must be received and kept before the rider signs in.

import type { Metadata } from "next";
import { EditorHandoff } from "@/features/submit/EditorHandoff";
import { editorLinks } from "@/lib/gpx-editor-links";
import { getCurrentUser } from "@/server/auth/session";
import { attachRouteAction, startFromEditorAction } from "../actions";

export const instant = false;
export const metadata: Metadata = { title: "Submit a trail", robots: { index: false, follow: false } };

export default async function FromEditorPage({ searchParams }: PageProps<"/submit/from-editor">) {
  const { h } = await searchParams;
  const id = typeof h === "string" ? h : "";
  const user = await getCurrentUser();
  const links = editorLinks(process.env);
  const back = encodeURIComponent(`/submit/from-editor?h=${encodeURIComponent(id)}`);
  const unconfirmed = !!user && !user.confirmed;

  return (
    <section className="flex max-w-prose flex-col gap-8 py-8">
      <h1 className="text-3xl font-semibold leading-tight">Submit a trail</h1>
      <EditorHandoff
        // A different file starts over.
        key={id}
        id={id}
        signedIn={!!user?.confirmed}
        unconfirmed={unconfirmed}
        signInHref={unconfirmed ? `/welcome?next=${back}` : `/sign-in?next=${back}`}
        editorHref={links.editor}
        allowedOrigins={links.allowedEditorOrigins}
        start={startFromEditorAction}
        attach={attachRouteAction}
      />
    </section>
  );
}
