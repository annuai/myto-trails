// Where the GPX editor and the main site point at each other, on one host or two. next.config.ts loads this file, so it may
// only import plain relative modules (no "@/" alias, no workspace packages).

import { getGpxEditorUrl, getSiteUrl, type SiteEnv } from "./site";

/** Absolute links the editor and the site use, so nothing breaks when the editor moves to its own host. */
export type EditorLinks = {
  editor: string;
  editorOrigin: string;
  mainSite: string;
  mainOrigin: string;
  /** The page that receives a file from the editor. */
  handoff: string;
  submit: string;
  privacy: string;
  /** The only origins the receiving page accepts a file from. */
  allowedEditorOrigins: string[];
};

/** The links for this environment. */
export function editorLinks(env: SiteEnv): EditorLinks {
  const editor = getGpxEditorUrl(env);
  const mainSite = getSiteUrl(env);
  const editorOrigin = new URL(editor).origin;
  return {
    editor,
    editorOrigin,
    mainSite,
    mainOrigin: new URL(mainSite).origin,
    handoff: `${mainSite}/submit/from-editor`,
    submit: `${mainSite}/submit`,
    privacy: `${mainSite}/privacy`,
    allowedEditorOrigins: [editorOrigin],
  };
}

/** The two host names when the editor has its own host, else null. */
function separateHosts(env: SiteEnv): { editor: string; editorHost: string; mainHost: string } | null {
  // Checked first so a build without GPX_EDITOR_URL does not start requiring SITE_URL.
  if (!env.GPX_EDITOR_URL?.trim()) return null;
  const links = editorLinks(env);
  const editorHost = new URL(links.editor).hostname;
  const mainHost = new URL(links.mainSite).hostname;
  // Same host: a rewrite would hide the whole site behind the editor, and the redirect would loop.
  return editorHost === mainHost ? null : { editor: links.editor, editorHost, mainHost };
}

/** `beforeFiles` rewrites that serve the editor page at the root of its own host; none while it lives on the main host. */
export function editorHostRewrites(env: SiteEnv) {
  const hosts = separateHosts(env);
  if (!hosts) return [];
  const has = [{ type: "host" as const, value: hosts.editorHost }];
  return [
    { source: "/", has, destination: "/gpx-editor" },
    // Left alone: build files, public assets the editor loads (map worker, logo, sample), the statistics proxy and crawler files.
    { source: "/:path((?!_next|vendor|brand|ingest|gpx-editor|robots\\.txt|favicon\\.ico).*)", has, destination: "/gpx-editor/:path" },
  ];
}

/** A permanent (308) redirect from the main host's `/gpx-editor` to the editor's own host. */
export function editorRedirects(env: SiteEnv) {
  const hosts = separateHosts(env);
  if (!hosts) return [];
  // Matched on the main host only, so the editor host can never redirect to itself.
  return [{ source: "/gpx-editor", has: [{ type: "host" as const, value: hosts.mainHost }], destination: hosts.editor, permanent: true }];
}
