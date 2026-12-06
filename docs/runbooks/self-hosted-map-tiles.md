# Self-hosted map tiles (for offline maps)

Status: **superseded by downloadable regions** (state by state), not a Worker. Offline maps and search are R2 files the rider downloads from the Offline maps screen: `regions/manifest.json` (each region has a `country`, set in `tooling/offline-regions/regions.json`; the screen groups by it, and a manifest entry without one counts as India, so adding a country needs no migration) plus, per region, a PMTiles map, a search file and (optional) a gzipped Valhalla routing file (`route`, with `unpackedBytes`; the phone unpacks it and routes offline through `modules/offline-router`), each with size and sha256. A route is answered offline only when one region holds every stop. Routing tiles need pyvalhalla 3.9.0 to match valhalla-mobile 0.6.4 (see the script header); Karnataka is 234 MB to download, 598 MB on the phone. Build one with `node tooling/offline-regions/build.mjs <id>` and upload under `regions/` in the public bucket. The search file also carries Overture Maps places (fuel, food, stays, sights, hospitals, bike repair; open data, attribute Overture Maps Foundation; `overture.py`, needs `pip install duckdb`, and the release in it expires after about two months, so bump it): Goa went from 1,609 to 14,569 places and 0.2 to 3.7 MB. `--search-only` rebuilds just that file, `--no-overture` skips them. Downloads run in the foreground only (iOS suspends a backgrounded app), so the screen is kept awake while one runs; an interrupted one resumes with a Range request. Get lost's place lists (every state, from the same India extract, about a minute) are built and uploaded with `node tooling/offline-regions/get-lost.mjs --upload` (R2 env as above) to `public/getlost/`; rerun when the extract is refreshed.
The app reads the manifest from `EXPO_PUBLIC_REGIONS_BASE_URL` in `apps/mobile/.env` (must be `<R2_PUBLIC_BASE_URL>/public`, e.g. `https://media.example.com/public`, because the media host maps the bucket root; no `.env.example` exists for mobile). While the map's centre is inside an installed region it uses the local style (`src/lib/offlineRegions/`); outside, or online, OpenFreeMap (`src/ui/map/style.ts`).
The Worker plan below is only a fallback if OpenFreeMap becomes unavailable: set `EXPO_PUBLIC_MAP_STYLE_URL` to the style it describes.

**Map size.** Unless `EXPO_PUBLIC_MAP_STYLE_URL` is set, the phone draws the bundled Liberty style (`assets/offline-map`) scaled by `MAP_SCALE` (`ui/map/style.ts`: labels, roads, route lines, pointer), because stock Liberty reads small on a phone. A custom style is used as given. The website map is not scaled.

Worker plan, not run: Nothing here has been deployed or tested; steps marked *(unverified)* are from the tools' documentation and need checking on the first real try.

## Why
The phone's offline map download (MapLibre `OfflineManager`) cannot save tiles from a single PMTiles file. It needs a normal tile service at `https://…/{z}/{x}/{y}`. OpenStreetMap's own servers forbid bulk downloads. So we serve our own: the map data sits in our R2 bucket as one PMTiles file, and a small Cloudflare Worker turns it into `{z}/{x}/{y}` tiles.

The app turns offline maps on by itself as soon as `EXPO_PUBLIC_MAP_STYLE_URL` is set (`apps/mobile/src/lib/offlineTiles.ts`, `apps/mobile/src/ui/map/style.ts`). Until then the "Save for offline" button saves trail details, access and route only.

## Parts
1. **A map file for India** (`india.pmtiles`, a few GB at most). Cut it from the Protomaps daily planet build with the `pmtiles extract` command and a bounding box around India (about 68,6,98,36). *(unverified: check the current command and the planet build's address on protomaps.com)*
2. **R2 bucket.** Upload it to a bucket separate from trail photos, with no public listing. Range requests must work.
3. **A Worker** that answers `/{z}/{x}/{y}.mvt` by reading the file from R2 with the `pmtiles` npm package. Protomaps publishes a ready Cloudflare Worker for this. *(unverified: use its current template rather than copying from here)* Add a cache header so each tile is cached at Cloudflare's edge.
4. **A style file** (JSON) that points at the Worker's tiles. Protomaps publishes a basemap style generator (`@protomaps/basemaps`). The style also needs fonts (glyphs) and, if icons are used, a sprite. Host both next to the style, since the style's `glyphs` address must be a normal URL. *(unverified)*
5. **The app setting.** Set `EXPO_PUBLIC_MAP_STYLE_URL` to the style file's address, for the mobile app and, if wanted, the website (`apps/web/src/features/map/osm-style.ts` already reads a style address).

## Checks before relying on it
- Open the style URL in the app's web build; the map should draw with no calls to `tile.openstreetmap.org`.
- On a phone, download a trail's offline pack and turn on airplane mode; the map must still draw around the trail.
- Look at the Worker's request count and R2 reads after a day, to confirm the edge cache is working.
- Keep the attribution: "© OpenStreetMap contributors" and Protomaps, as their terms ask.

## Costs
R2 storage is cheap and R2 has no egress fees. Workers have a free daily allowance and then a small per-request price. *(unverified: check Cloudflare's current pricing)*

## Not decided
Who builds it, and which minimum and maximum zoom levels the download should use. The app currently asks for zoom 8 to 15 around the route with 3 km of margin.
