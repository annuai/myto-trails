# GPX editor (2026-11-28)

A browser-only tool at `/gpx-editor` that turns a raw ride recording into a clean, private GPX, to download or to hand to "Submit a trail". The server keeps nothing until the rider is inside the submit flow.

## Scope

- **Always visible:** import (choose, drop, sample), rename, trim (two keyboard-operable handles plus km inputs), set start/end at a picked point, tidy GPS drift at the ends, privacy trim (500 m / 1 km / 2 km), places (add on map or at a km, rename, note, drag, delete), undo/redo, "ready for Moto Trails" check (server rules), export, upload to Moto Trails, restore after refresh.
- **Behind "More tools" (closed):** reverse, cut a section, remove GPS spikes, reduce points, extend start/end with a straight line, append another GPX, units.
- **"Fix start and end"** means: set them at any point, remove drift, trim for privacy, and optionally extend with a labelled straight line.
- **Out, and why:** extra map layers, DEM elevation, road snapping (need new providers; free tier only); dragging single points (spikes and cut cover it); splitting files (trim and export twice); editing timestamps; any server-side library.
- The reference app (gpxplore.net) is a functional reference only. Layout and look are Moto Trails' own.

## Approaches

| Question | Options | Pick and why |
|---|---|---|
| Home | separate app and Vercel project; inside `apps/web` | inside `apps/web`: shares tokens, UI, map and GPX code, free, and the subdomain is DNS plus one env var |
| Chrome | several root layouts; client `SiteChrome` switching on the route segment | `SiteChrome`: no route churn |
| Editing | mutate points; keep the source and record edits | record edits: cheap undo, trim can be widened again |
| Chart | library; SVG | SVG, no new dependency |
| Handoff | URL or form POST; same-tab redirect; `window.open` + `postMessage` kept in the receiver's IndexedDB | `postMessage`: works across origins, nothing stored on the server, survives sign-in, editor stays open |

## Handoff (v1)

The editor opens `/submit/from-editor?h=<uuid>`; that page posts `mt-gpx-ready`; the editor answers with `mt-gpx-file`; the receiver stores it in IndexedDB for 24 h and acks `mt-gpx-received`. Both sides check origin, source window and id. Signed in, it creates a draft (`clientId = h`, so a reload cannot duplicate it), uploads, attaches and opens step 1.

## Moving to gpx.moto-trails.com

1. Add the domain to the same Vercel project and point a CNAME at it.
2. Set `GPX_EDITOR_URL=https://gpx.moto-trails.com` and redeploy: this turns on the host rewrite, the redirect from `/gpx-editor`, canonical/sitemap URLs and the handoff allowlist (`lib/gpx-editor-links.ts`).
3. On a preview, check the editor chrome, `/vendor/maplibre` and `/ingest` on the subdomain. Sessions saved on the old origin are not carried over.

## Decisions taken (change if wrong)

Own slim header, no site footer; sample route is the published Manchanabele track; export keeps timestamps by default, uploads drop them; editor accepts 25 MB (upload stays 5 MB); handoff file kept 24 h, editor session 7 days; "extend" draws a straight line; place notes are exported but the server keeps only names; indexable, linked from the footer and submit step 2, not the main nav. Visuals follow the shipped site components (rounded-lg buttons, `trails.css` tokens).
