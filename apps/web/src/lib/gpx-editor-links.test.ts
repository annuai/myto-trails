// @vitest-environment node
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { describe, expect, it } from "vitest";
import { editorHostRewrites, editorLinks, editorRedirects } from "./gpx-editor-links";

const main = { NODE_ENV: "production", SITE_URL: "https://moto-trails.com" };
const split = { ...main, GPX_EDITOR_URL: "https://gpx.moto-trails.com/" };

describe("editorLinks", () => {
  it("puts the editor under the site by default", () => {
    expect(editorLinks(main)).toEqual({
      editor: "https://moto-trails.com/gpx-editor",
      editorOrigin: "https://moto-trails.com",
      mainSite: "https://moto-trails.com",
      mainOrigin: "https://moto-trails.com",
      handoff: "https://moto-trails.com/submit/from-editor",
      submit: "https://moto-trails.com/submit",
      privacy: "https://moto-trails.com/privacy",
      allowedEditorOrigins: ["https://moto-trails.com"],
    });
  });
  it("follows GPX_EDITOR_URL and allows only that origin", () => {
    expect(editorLinks(split)).toMatchObject({
      editor: "https://gpx.moto-trails.com",
      editorOrigin: "https://gpx.moto-trails.com",
      handoff: "https://moto-trails.com/submit/from-editor",
      allowedEditorOrigins: ["https://gpx.moto-trails.com"],
    });
  });
});

describe("host rules", () => {
  it("are empty while the editor is on the main host, and do not need SITE_URL when unset", () => {
    for (const env of [main, { ...main, GPX_EDITOR_URL: "https://moto-trails.com/gpx-editor" }, { NODE_ENV: "production" }]) {
      expect(editorHostRewrites(env)).toEqual([]);
      expect(editorRedirects(env)).toEqual([]);
    }
  });
  it("rewrites pages on the editor host but leaves assets and the statistics proxy alone", () => {
    const rules = editorHostRewrites(split);
    expect(rules.every((r) => r.has[0]!.value === "gpx.moto-trails.com" && r.destination.startsWith("/gpx-editor"))).toBe(true);
    // Next's own matcher, so a pattern it cannot compile fails here and not at build time.
    const matches = (path: string) => rules.some((r) => getPathMatch(r.source, { strict: true })(path) !== false);
    for (const p of ["/", "/help", "/a/b"]) expect(matches(p), p).toBe(true);
    for (const p of ["/_next/static/x.js", "/vendor/maplibre/worker.mjs", "/brand/moto-trails-logo.svg", "/ingest/e", "/gpx-editor/sample.gpx", "/robots.txt", "/favicon.ico"]) {
      expect(matches(p), p).toBe(false);
    }
  });
  it("redirects the main host's /gpx-editor permanently", () => {
    expect(editorRedirects(split)).toEqual([
      { source: "/gpx-editor", has: [{ type: "host", value: "moto-trails.com" }], destination: "https://gpx.moto-trails.com", permanent: true },
    ]);
  });
});
