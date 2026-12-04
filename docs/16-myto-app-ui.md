# 16 — The Myto app: UI, navigation and tech stack

Design for the phone app described in [15 — Myto app architecture](15-myto-app-architecture.md). **This document replaces doc 15's navigation (§1 five tabs, §4.2) and its framework choice detail (§4.1)**; everything else in doc 15 (sync, recording, privacy, backend, delivery) still stands. The app is started in [`apps/mobile`](../apps/mobile/README.md) (Expo, runs on the web for testing; see its README for what is real and what is a stub). [`prototype/myto-app.html`](prototype/myto-app.html) is the earlier throwaway click-through. Choices marked **(my call)** were not decided by the owner. Items marked **(open)** need a decision or a real-device test.

Sources: three design reviews run on 25 October 2026 (navigation and UX, tech stack, design system), the owner's six screenshots of the Ather app, and docs 03, 09, 14, 15. Library versions and prices were checked on the web on that date by the review; **recheck before the spike**.

## 1. Intent

One app for the whole of a ride: find a trail, get ready, ride and record, look back, ride with a club. Fast, simple, not cramped. The owner likes Ather's app: lots of white space, one large hero number per screen, soft rounded cards, a light home and dark stats screens.

**Goals:** glanceable; one-handed and glove-friendly; works with no signal; looks like the same family as Moto Trails and the Myto shop.
**Non-goals (v1):** chat, public feed, public speed or distance rankings, turn-by-turn road navigation, anything that shows the exact location of a sensitive trail.
**Anti-goals:** a "super app" where no module is good; a screen that needs two hands or reading while the bike moves; colour as the only signal.

## 2. Navigation

**Four tabs and one action:**

`Dash` · `Trails` · **Record** (raised centre button) · `Clubs` · `You`

| Item | Job |
|---|---|
| **Dash** (motorcycle icon) | What is next. Next trip with packing progress and offline status, due-soon list, trails near you, latest ride |
| **Trails** | Search, near me, filters, saved, offline packs; trail detail with access first |
| **Record** | Get ready, start, ride. The most time-critical action, so the biggest target in the app |
| **Clubs** | Clubs, ride plans, Going or Maybe. Plural, so it is not confused with the shop's "Club Myto" WhatsApp page (doc 15 §4.5) |
| **You** | Totals line, ride log, notes and recordings, garage, safety contact, offline packs, settings, privacy, erase everything |

**Why not the owner's four (Dashboard, GPX recorder, Trails, Club):** a combined Dashboard mixes history, planning and preparation, and is empty on day one; "GPX" is a file format, not a rider's job (label it Record); and settings, privacy, garage and safety would have no home. Doc 15 §10 needs a one-tap erase and a device list. **Decided by the owner, 25 October 2026: four tabs plus a raised Record button.**

**Why not five tabs (doc 15):** a separate Plan tab is folded into Dash (next trip and due-soon), which removes a tab without losing a feature.

**Rules**
- While recording, the live screen is full screen with **no tab bar**. Elsewhere, a 56 px **ride bar** sits above the tab bar (recording dot, time, distance, Open). Reopening the app during a ride lands on the live screen.
- First screen: Home if there is an upcoming trip or an unfinished ride; Trails for a new account.
- Notifications are a bell on Home, not a tab. Search is the first thing on Trails.
- Safety is never behind a tab: SOS lives on the live screen, the contact and check-in timer in You, the timer started from Record.
- Every swipe has a visible button. No gesture is the only way.

Club depth is v1-light: the web Club view, Going or Maybe, one push for tomorrow's ride. Group checklist, chat and live location wait for the privacy review (doc 15 §13.5).

## 3. Visual language

**"Survey sheet" for the web, "soft survey" for the app.** Keep Myto's paper, ink, survey blue and status colours; take Ather's structure: soft rounded cards on a quiet background, one hero per screen, big numerals, generous space. The web's hairline-only, no-card rule is dropped on phones (hairlines vanish in sunlight and with gloves). Brand red stays out of the UI.

**Colour** (light values are from `packages/tokens`; dark and tints are new)

| Token | Light | Dark |
|---|---|---|
| paper (screen) | `#f2ede8` | `#121211` |
| card | `#fbf9f6` | `#1c1c1a` (raised `#242422`) |
| ink / text | `#1a1a1a` | `#f2ede8` |
| muted | `#6b6560` | `#a8a29b` |
| accent (survey blue) | `#1f4a6b` | `#8fbbdc` (text on it `#121211`) |
| good / caution / stop | `#2d6a3e` / `#8a5a00` / `#a32d1c` | existing `-dark` tokens |
| route-art tints (decor only) | sand `#e8dccb`, sage `#cfe0c8`, clay `#efcfc2`, sky `#cfdde8` | same, dimmed in dark |

The review computed contrast for these (text ≥ 4.5:1) but **nothing has been tried on a phone in sunlight (open)**. The web's dark mode only defines status colours, and its accent is 1.83:1 on dark, so the dark accent above is required before any dark screen ships.

**Light for planning, dark for riding.** Home, Trails, Clubs, You are light. Record (live) and Ride story are dark, bold and high contrast, like Ather's stats screens. An ambient or user switch can darken everything at night.

**Styles (themes).** The default style is **Contour**; the look above is **Survey**, kept under Others > Style (riders are not asked at the start). Contour is the expressive style on the same paper, ink and survey blue: gradient fills, coloured glows, a time-of-day sky on hero cards, topographic contour lines over the top of each page, lit and lifted cards (the Dash action cards as warm gradients), pill buttons and springy motion. It breaks this section's "no gradients / shadows only on floating things" on purpose. Gradients in either style are warmed with a hint of the brand red, never blue; survey blue stays a text and link colour. How themes work: [design-tokens](design-tokens.md#themes).

**Type.** Geist for text, Geist Mono (tabular) for every number and unit, Michroma only for the wordmark. Screen title 30/600; section heading 18/500; body 17; label 15 (minimum); caption 13. Live screen: hero 88, secondary 44. Support system font scaling to about 130%. Sentence case.

**Shape and space.** Cards 24 radius, controls and buttons 16, chips pill. Screen margin 20; gap between sections 32; card padding 20 to 24. No shadows except the ride bar, the Record button, sheets and map controls. Pressed state is a tinted fill.

**Touch targets.** Browse 48 minimum, buttons 56, Record button 76 (raised), live screen buttons 88 high, stop and SOS require a held press. This is larger than the web's 44. Status is always symbol plus word plus colour.

**Radii note.** The docs say 0/2/4 radii but `packages/tokens/src/trails.css` ships 0/8/16/24/32. The app uses the shipped scale. **Decide which is canonical for the web (open).**

## 4. Components

Port as logic, rebuild in React Native (do not import web components):

| Component | Notes |
|---|---|
| StatusChip | Glyph, word, colour; the word is mandatory. Share `status-map.ts` (move it from `apps/web/src/ui/StatusBadge` to a shared package) |
| GoNoGoStrip | Three rows in decision order: access, condition, verified date |
| HeroCard | Label, one big line or numeral, chips, progress bar, one primary button |
| TrailRow / TrailTile | Route-art thumbnail, name, mono stats, status chip; tile is the horizontal-scroll form |
| RouteArt | The track's simplified line on a tint; also used on tiles in Ride story and Latest ride |
| ListCard | Rows with 56 minimum height and a label left, value right |
| Marquee (`ui/Marquee`) | One line that rolls when it does not fit (the turn card's distance to go); still, with an ellipsis, under reduce motion |
| Banner | Dark card for something the rider must act on (stale pack, sync problem) |
| BottomTabBar, RecordButton, RideBar | As section 2; Record is the raised accent circle |
| LiveStat | Label, mono value, unit; GPS-lost shown as icon plus word |
| HoldButton | Stop and SOS: a fill ring over 1 s (SOS 2 s), haptic |
| OfflinePackRow | Size, state (not downloaded, downloading n%, ready, update available, failed), verified date |
| BottomSheet | Filters, Note, SOS confirm; handle plus a close button |
| SortableList (`ui/SortableList`) | Rows re-ordered by holding the handle and dragging; "Move X up / down" actions on the handle for screen readers; no edge auto-scroll, so short lists only |

## 5. Screens (v1) — all in the prototype

1. **Home.** Hero "Next ride" (trail, date, access chip, packed progress, pack status, Start ride). Banner for a stale offline pack. Due soon (max 3). Near you (tiles). Latest ride as a toll-ticket slip (`features/ride/RideTicket`: torn top, date and a number counting up from the first real ride, the route on the map, then Out, Time, Distance and Top speed as printed lines; tap opens the ride story). Other card ideas are kept at `/dev/ride-cards`. Empty state: "Find your first trail" and "Plan a trip".
2. **Trails.** Search, chips (Near me, Open now, Saved, Offline, Filters), trail rows with status chip, map toggle later.
3. **Trail detail.** Route art, name, stats, go/no-go strip, Download for offline (size), Send to Google Maps, Ride this trail. A restricted or unverified trail shows its warning before any download button, and is never labelled open (doc 14 §2.4).
4. **Record, ready.** Readiness list (GPS, battery, offline pack, background recording permission), route row (a trail, a GPX file for this ride only, or stop following; `features/ride/RouteSheet`), hydration and check-in settings, a 72 px Start ride. Checklist chip never blocks Start. The start choices are quiet cards: the chosen one takes its tint's gradient and a check (no radio dots or outline), and Start names what it starts. Tapping a card only chooses it; Start asks for a missing place or terrain (opens its sheet), and the card's own button changes it. Holding the tab bar's Ride button opens a dial (`ui/RideDial`): the bar steps back, the three kinds of ride spring out of the button as pills in their ride-screen tints, and the button's arrow turns to the one the finger points at; letting go picks it; the ride screen opens with that choice made and starts it (or asks for the place or terrain first). A plain tap opens the screen as before. **Get lost** is a start card beside "Set a destination": the rider picks a terrain and how far, `lib/getLost` picks a random named place of that kind that the router can reach, and it becomes the ordinary destination. It is random on purpose (the road may not be scenic, and the card says so); the destination sheet gets a Randomize button while the card is chosen. Places come from our per-state lists on R2 (`getlost/index.json` under the regions host, every state); public Overpass is only the fallback outside them, because it was too often at capacity to rely on. Places come from three public Overpass servers asked at once (`lib/overpass`, shared with the pre-ride fuel check: first answer wins, two retries with a doubling pause if all are busy); the rider is told "check your signal" only when none could be reached, and "busy, try again in a minute" when they answered without a list.
5. **Record, live.** Dark, no tab bar, screen on. Distance hero, moving time, speed, map, "on route" cue, Note, Waypoint, Hold to stop, Hold for SOS. No text entry, menus or dialogs while moving; prompts wait until stopped. The exception is a trip day's leg question (`features/ride/LegPrompt`: Off to a place, show the route, skip, undo): a card over the map that answers itself, so it never needs a tap; "Another place" is offered only when stopped or paused.
6. **Ride story.** The Ather idea: after Stop, a recap with a hero distance card (`ui/RideHero`: the ride's real map with its streets veiled back in the card's colour and the route crisp on top, inking on as the figures count up; it replaces the separate map card), route, highlights (longest stop, best stretch, waypoints), start and end, Trim, Save, Discard. Replaces a plain stats screen. A tap on its map opens it in a sheet to pan and zoom; a waypoint there (dot or chip) opens a second sheet with a Google Maps link (`features/story/RideMapSheets`). "Submit as trail draft" is v1.1.
7. **Clubs.** Next club ride with Going and Maybe, your clubs, find a club.
8. **You.** Totals line (personal only), ride log, notes, garage, safety contact, offline packs, settings and privacy, erase everything, emergency-services disclaimer.

Also in v1, not yet drawn: offline packs list, plan trip and checklist editor, safety setup, sign-in and devices, permissions guide per phone brand.

**Home design notes from Ather:** one big thing first; status in a dark banner when action is needed; "View … →" full-width rows to go deeper; horizontal highlight cards with route art. **Not copied:** its colours, imagery, wording, or swipe-only actions. Lifetime-savings style stats are not a fit; the totals line stays inside You.

## 6. Core flows

- **Plan, ride, log:** Trails → trail → Ride this trail (or Home → Next ride) → pack and checklist → Record, readiness passes → Start → ride (audio hydration cue, one-tap Note and Waypoint) → hold Stop → Ride story → trim, name, Save.
- **Find, download, navigate:** search → read access and condition first → Download for offline (size, Wi-Fi hint) → "Ready offline" chip on every list → Ride this trail → Record with the route loaded, "back on route" cues; hand-off to Google Maps for road legs.
- **Join a club ride:** Clubs → ride plan → Going → it becomes Home's next ride → push the day before.

## 7. Tech stack

**Decision: React Native with Expo (dev builds), unchanged from doc 15, with a custom Kotlin recorder.** Flutter ties on UI and maps but shares nothing with `packages/domain`, the Zod schemas, the tokens or the API client. Kotlin Multiplatform and native cost two UI codebases for a small team. Native Kotlin is kept only as the recorder.

| Layer | Pick | Fallback / risk |
|---|---|---|
| Framework | Expo SDK 58, React Native 0.88 (New Architecture only), dev builds | Flutter if sharing TypeScript stops mattering |
| Recording | Small Kotlin foreground service as an Expo module, writing points to SQLite every few seconds, surviving the JS process dying; `expo-location` on iOS | Transistorsoft background-geolocation (about $399 per app, **price unconfirmed**); `expo-location` alone is not trusted for a 4-hour ride |
| Maps | `@maplibre/maplibre-react-native` 11, self-hosted vector tiles on R2 | Whether MapLibre's offline manager accepts PMTiles is **unverified**; fallback is downloading regional MBTiles |
| Local DB | `op-sqlite` (WAL) with our own sync (doc 15 §4.3) | `expo-sqlite`; PowerSync only if Club data grows |
| Auth | Supabase Auth with PKCE (`supabase-js`, secure storage) | Own device tokens for Myto Navi only |
| Styling | Uniwind (Tailwind v4) with a theme generated from `packages/tokens` | Unistyles 3 (NativeWind v5 is still a release candidate) |
| Navigation | Expo Router | |
| Lists | FlashList | |
| Push | `expo-notifications`, FCM and APNs | |
| Delivery | EAS Build, EAS Update for JS-only fixes | Fastlane |
| Testing | Maestro on real devices; Vitest or Jest on shared packages | Detox |

**Platform order (decided by the owner, 25 October 2026):** Android first (doc 15 §13.1), iOS when the recorder is proven.

**Sharing tokens without drift.** Keep CSS in `packages/tokens` as the source; add the dark and ride-mode values; add a build step that emits a `theme.ts` for the app and a `@theme` block for Uniwind; run the existing contrast tests on dark and ride pairs in CI; extend `tooling/check-colors.mjs` to cover `apps/mobile` and `rgb()` or named colours. Move `status-map.ts` to a shared package.

**Spike S0 must prove** (extends doc 15 §12): a 4-hour recording on at least four real phones (Xiaomi or Redmi, Oppo, Vivo, Samsung) with the screen locked and battery saver on, under 1% points lost, comparing the Kotlin service, `expo-location` and a Transistorsoft trial; the Kotlin service and JavaScript sharing one SQLite file safely across a process kill; an offline MapLibre pack from R2 rendering with no network; background voice recording alongside GPS; Metro resolving the shared packages and the generated theme; Supabase PKCE sign-in and refresh through a universal link; one over-the-air update on a release build.

## 8. Changes needed in other documents

- **Doc 15 §1, §3, §4.2:** five tabs become four plus Record (this doc). §4.1 gains SDK 58, New Architecture and the custom recorder.
- **Doc 15 §4.4 contradicts §4.5** (email-link exchange for a device token versus Supabase tokens). Make §4.5 canonical; reduce §4.4 to token storage and app lock.
- **Doc 15 §6:** Android 14 and later needs the `FOREGROUND_SERVICE_LOCATION` permission; Android 12 and later restricts starting a foreground service from the background, so recording must start from a tap in the foreground. Add the Play background-location declaration. Decide PMTiles or MBTiles for offline.
- **Doc 15 §2:** move a minimal safety check-in ("tell my contact if I am not back by X", manual SOS sheet) from Next to the first release; crash detection stays out. Add a pre-ride readiness check and a post-ride save, trim or discard step.
- **Doc 15 §4.5:** Supabase does not put an `email_verified` claim in the token; the custom access-token hook is required.
- **Repo:** `packages/api-client` is cited in the docs but does not exist; it is on the critical path.
- **Docs 08, 09:** record the radii decision and the app's dark palette once agreed.

## 9. Decisions needed

1. ~~Four tabs plus Record~~ **Decided (25 Oct 2026): yes.**
2. ~~Android first~~ **Decided (25 Oct 2026): yes.**
3. Is Club in v1 at the light level in §2?
4. Is the minimal safety check-in in v1?
5. Which radii scale is canonical for the web?
6. Real phones for the spike: which four, and who holds them?
7. The questions in doc 15 §4.5 and §13 about the shop's Supabase project (asymmetric signing keys, who owns it).

## 10. Build order

Per doc 15 §12, with Home as a stub in S1 (saved trails, near you) that gains cards as modules arrive: **S0** spike → **S1** shell, Home stub, Trails, offline pack → **S2** checklists and reminders on Home → **S3** Record, Ride story, notes, waypoints → **S4** Clubs and push → **S5** garage and fuller safety. The Expo app begins after the S0 gate; the prototype is for design review only and will be discarded.

## 11. Added after the first build (26 October 2026)

- **Documents and emergency** (You tab): driving licence, vehicle with registration, insurance and PUC, emergency contacts (one main contact, call button), blood group and allergies. Expiry dates create reminders in the to-do list. Stored on the device only for now; move to secure storage and an erase path (already in You) before release. Photos of documents are not built.
- **To-do list:** add and remove, common items with a date picker (PUC, insurance, licence, camera, first-aid), or write your own. **Service items** (chain lube, chain clean, engine oil, full service, tyre pressure) are due "after N km or M months, whichever comes first". Myto only knows kilometres recorded in the app, so the text says "about", the date limit always holds, and the circular-arrow button restarts the count after the job is done. Suggested intervals are starting points and editable.
- **Ride story to Trails:** Upload builds a GPX (with waypoints), lets the rider name it, set difficulty and access, and trim the first and last 0, 200 or 500 m. It is sent as a draft submission for moderation (doc 14 §5); until sign-in exists it is queued on the device and says so.
- **Icons:** Lucide (ISC licence), through one `Icon` component. **Logo:** one `Logo` component, dark on light screens and white on dark ones; the supplied file is 91×42 px, so a vector (SVG) version is needed for large sizes and the store listing.
- **Trip days:** a one-day trip has no "Day 1": its places and note sit on the trip page (`TripDayFields`); a longer trip opens one day at a time in a sheet. One primary action, "Add a place" (search, pasted coordinates, Home or the map), with "Add a trail" and "Import a GPX file" under it; both become places at their start, carrying the line. A GPX line keeps at most 300 points and is refused past 14 KB a trip, so the trip still syncs (`lib/gpxStop`). Places re-order by their drag handle; tapping one opens its sheet (name, except a trail's; kind and pass through, except a trail or track; Move up/down for lists longer than the screen, remove). Share this ride's "Take a photo" uses the film camera (`features/camera`), and its look is baked into the photo before it goes on the card.
- **Riding legs** ([spec](superpowers/specs/2026-11-28-trip-day-legs-design.md)): a trip day, a trail ridden on its own and an imported GPX file are all ridden as legs. The screen guides to a rider being helped, then a chosen place, then the leg, then the group's meeting point. Records of the day's places are waypoints with the rider's own place names, so they are never drawn or counted live, and are left out of GPX exports and trail submissions; the story shows arrivals only.
- **Ready-to-ride checks** now use real data: licence, insurance, PUC, emergency contact, overdue to-dos, offline pack of the next trip.

## 12. Connected to the website (26 October 2026)

**No new database.** The app never connects to Supabase. It calls the website's `/api/v1`, which reads the existing trails database with row-level security and public DTOs; the service key and connection string stay on the server. The only database change is one table, `app_auth_code` (migration 0019), for one-time sign-in codes.

- **Sign-in** is the website's email link plus a PKCE code exchange for a device token ([ADR 0007](adr/0007-app-sign-in-through-the-website.md)). Tokens are listed and revocable under Account, Connected devices.
- **Trails** (list, search, detail, route line, photos, safety notes), **Saved** (`/me/saved`) and **ride upload** use the real endpoints. Upload runs the same steps as the website's submit form: draft, GPX upload, route, basics, route, details, access, review, submit. Moderators review it; it is never published automatically, and a recording never creates verified access.
- **Offline copy** now saves the trail's details, access and route on the device. Map tiles still need a connection.
- **Landscape** (`ui/Columns`) is two columns, `left` then `right`, which wrap by width (`layout.columnMin`). Android turns the screen before the app can redraw, so a page must be right in both orientations from its styles alone and must never swap trees (`landscape ? a : b` around a map or a column rebuilds it and shows the old layout meanwhile). Portrait is left then right; check the balance by eye after adding a block.
- **Ride recording** (`app/ride/live.tsx`): in landscape the system status bar is hidden for room and the clock, the one useful part of it, sits in the header row after the compass and the "Recording" word. Upright the bar stays and shows the time itself. Its two sets of controls are picked by the app, so while a turned screen waits for the redraw `ui/TurnCover` shows a spinner: the native layout alone gives it a size, since anything the app drew on the turn would arrive too late.
- **Ride rotation** (Android phones, live screen only): the app turns the screen from gravity (`lib/rideOrientation`), as Android's own rotation flips on a bump or pothole. A new side must hold, without jolts, for 0.7 s stopped or 2 s moving, so a deliberate turn works with no lock button; lying flat or auto-rotate off changes nothing. Large screens are left to Android, which ignores an app's orientation there. The jolt and pull limits are loose so engine vibration does not block every turn (very harsh shaking can still delay one until the bike slows); not yet tried on a bike.
- **Maps** are OpenStreetMap through MapLibre: `maplibre-gl` in the web build (tested), `@maplibre/maplibre-react-native` on phones (written, **not yet run on a device**; needs a development build). The live recording screen draws the GPX track on the map as the ride happens and follows the rider (the rider's pointer is drawn by the map at their coordinates, never as a view over the screen, which jumped on every recentre and turn of the phone: a red arrow, or a dot while the way they face is unknown, with a soft red ring as wide as the GPS accuracy only while that is poor (on above 25 m, off below 15 m, `haloShown` in `lib/puck.ts`), gliding between fixes with the camera, `ui/map/puck.tokens.ts`; it is drawn on the planned road only within twice the fix's accuracy, 10 to 30 m, `snapLimitM` in `lib/rideCamera.ts`; while following the rider on the live map, with or without a destination, the map tilts to a 2.5D view with the rider low in it, with a 2D / 3D button that is remembered, `canTilt` and `followView` in `ui/map/cameraMove.ts`; the map's compass sits below whatever the screen floats over that corner, `covered.topRight`); the ride story and trail page show the track or the published route. OpenStreetMap's public tile servers allow light use only and forbid bulk downloading, so set `EXPO_PUBLIC_MAP_STYLE_URL` to a tile provider or our own tiles before launch, and offline map packs need that too.
- **Open:** the production web build needs its own origin in `APP_REDIRECT_URIS` and `API_CORS_ORIGINS`; the R2 bucket needs a CORS rule if a web build uploads straight to it (phones do not); the shop sign-in from doc 15 §4.5 is not part of this.

## 13. Added since (27 to 29 October 2026)

The app is now named **Myto Moto** (store name; the iOS project is `apps/mobile/ios/MytoMoto`). Each item has its own design under [docs/superpowers/specs/](superpowers/specs/); this list only says what exists.

- **Ride companion** ([design](superpowers/specs/2026-10-28-ride-companion-features-design.md)): check-ins, group rides with an invite link and live status, condition reports (links to routes shared by older versions can only be stopped, under You, Privacy). Needs the website's `/api/v1` and migration `0023_ride_companion.sql`. The invite page `/join/CODE` can show a "Get the app" button when `APP_DOWNLOAD_URL` is set.
- **Ride journal, pause and stop detection** ([design](superpowers/specs/2026-10-28-ride-journal-design.md)): notes during a ride, pause, a prompt when the bike seems stopped. Recorder durability and streamed backups (format v3) are in the [plan](superpowers/plans/2026-10-28-phase1-recorder-durability.md).
- **Film looks for journal photos** ([design](superpowers/specs/2026-11-13-film-capture-design.md)): a Film step after Take photo / Add photo, and a Film button on a saved photo. Twelve looks with a strength, swipe the picture to change (maths in `lib/filmLook.ts`, drawn by the Skia shader, see In-app camera). The look is baked into `{id}.jpg`; the untouched original stays on the phone as `{id}.orig.jpg` (not in backups), so a look can be changed or removed. Share goes through `lib/photoShare.ts`, the seam to the photo composer.
- **In-app camera** (`features/camera`, VisionCamera v5 + Skia): Take photo opens a full-screen viewfinder with the film look drawn by a GPU shader on every frame (swipe or tap a look, strength slider, tap to focus, 1×/2×, flash, grid, flip, library). Twelve looks: the colour grades, an S-curve, split toning, grain, vignette, a light leak, and a real CMYK and a newsprint dot screen. `lib/film/filmShader.ts` is the one shader (SkSL) for the viewfinder, the Film preview and the baked photo, so they match; `skiaFilm.ts` bakes the saved JPEG. One photo output per viewfinder mount (`LiveCamera`, inside the Modal): an output shared across reopened sessions aborts the app when the old session is freed. Needs a native rebuild (`pod install`). Browser keeps the old SVG preview.
- **Animated mascot** (`ui/mascot`, Skia + Reanimated): a traced SVG is skinned to a skeleton instead of cut into parts, so the outline and fills bend together and nothing breaks off. `rig.tokens.ts` holds the bones and weights, `rig.ts` the maths (plain numbers, runs on the UI thread, tested), `TrailDog.tsx` draws it; the rock is drawn still below a line along its top, the dog above it, so paws can be planted while it walks in. A new SVG needs its own bones, not a new engine. Preview: `/dev/mascot`. The browser has `TrailDog.web.tsx` (same rig as SVG).
- **Pillion visits** (`lib/story/visits.ts`, `PillionHost`, `ui/PillionDialog`): Pillion turns up as one dialog (picture, title, line, one button) for six visits: hello, waiting, rest, map, finished, campfire. The greeting is the live waving dog (`ui/mascot/WaveDog`), on a random 3rd to 5th open for a new rider (and at least a day after the welcome flow) or one of the next 3 opens for an existing one, once, on Home only (`lib/story/greeting.ts`). Finished, rest and campfire come from a ride that just ended; map from a trip 2 days out; all count with the story's one-Moment-a-session rule. Notifications (`lib/pillionReminders.ts`: resting after a 3 h ride, waiting after about a week, at most one a week, two in a row at most, 9:00 to 20:00) open the same dialog through `/pillion?visit=<id>`; switch under Smart reminders. A picture cut off at its edge (`bleed` in `assets/pillion/poses.ts`) sits flush against the card's edge. Preview every visit at `/dev/mascot`.
- **Motion detection** ([design](superpowers/specs/2026-10-29-motion-detection-design.md)): GPS, shake, steps and the phone's activity recognition fused to decide whether the rider is moving, with a trace recorder for tuning. Built; not yet tuned on real rides.
- **Notifications** ([design](superpowers/specs/2026-10-28-notifications-design.md)): local reminders for trips and to-dos, a break reminder with a rider-chosen interval and three buzzes.
- **Ride notification** ([design](superpowers/specs/2026-10-29-ride-notification-design.md)): Pause, Resume and Help from the lock screen while recording.
- **Offline maps, daylight (sunset) check, auto-arrive, ride import, year recap, rider tiles.** Offline maps replace the "map tiles still need a connection" note in §12; they depend on the tile source in [self-hosted map tiles](runbooks/self-hosted-map-tiles.md).
- **Year recap share cards** (`ui/RecapCard`, `ui/RecapPicker`): five 9:16 story cards (month by month, days ridden, distance, longest ride, your title with Pillion), each making one point, with the Myto logo and the year at the top. The rider swipes through them on Your year and shares the one in the middle. None shows a map or a ride name; longest ride needs two rides, your title needs a title.
- **Crash detection (beta, off by default)** ([design](superpowers/specs/2026-10-29-crash-detection-design.md)): a hard impact at speed, then a dead stop, starts a 60-second "Are you OK?" countdown. No answer tells a group ride you need help and offers calls to your main contact and 112. It never messages anyone by itself.
- **Fuel costs:** a page with mileage and petrol price settings and a date range picker.
- **Ride events** ([design](superpowers/specs/2026-11-01-ride-events-design.md)): a rider or a club announces a dated ride; riders reply going, maybe or can't make it (with a reason only the host sees), check in by being at the meeting point, and the host starts it as a group ride with optional Captain, Marshal, Medic and Sweep jobs and a stretch warning. Events appear in the Clubs tab and on the club page. Crash detection also gained Road, Mixed and Off-road presets. Built; the server tables need migration 0029 and nothing has run on a device yet.

- **Moments** (Marks, titles, standing, year; design in [rider-story](superpowers/specs/2026-11-12-rider-story-design.md)) appear in four places only: the ride story after a ride, the Dash card, Year in Rides, and at most one nudge a week. Never on ride, navigation, tracking or error screens.

**Still true from §12:** the phone map and sign-in redirect have not all been run on a device. Treat anything above that touches background behaviour (notification buttons, recording while locked, motion sensors) as untested until it has been ridden with.
