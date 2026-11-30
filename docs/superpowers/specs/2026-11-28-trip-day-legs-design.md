# Places per trip day, ridden as legs; saved routes removed

Status: **built 2026-11-28, not yet run on a phone**.

## Intent
Riders think "where am I going", not "which route". A trip day is an ordered list of places; rider-made routes go.

## Approaches
| | Trade-off |
|---|---|
| Stop the recording at each place | riding past or parking nearby ends the ride; fuel stops make tiny rides; the day's story and totals split |
| **One recording per day, with legs (chosen)** | one ride and story per day |
| Keep saved routes beside places | three concepts (route, trail, day) that even the owner found unclear |

## Decisions
- **A day holds places**, added one after another and dragged to re-order. A place is a destination or **pass through** (steers the road, never asks on arrival).
- **A trail or an imported GPX file** is added as a place at its start point, carrying its line. Navigation goes to the start; there the app asks "Show the route on the map?" and the line is followed. GPX import stays only for this; there is no saved list. Off-route buzzing applies while following a line.
- **Arriving**: the rider usually pauses. On resume: "Off to Madikeri?" with **Go**, **Another place** (the skipped one stays on the day to go to later) and not now.
- **Riding off unanswered** (auto-resume): the same card; guidance starts after 10 s unless cancelled. The trail-start question follows the same rule. Nothing needs a tap while moving.
- **Riding past a destination**: "Skip Coorg?"; unanswered for 10 s it skips and offers **Undo**.
- **Removed**: the Route screen, drawing routes, the saved-routes list and store, sharing a ride or route as a link. Kept: trails, GPX export of own rides, submitting a ride as a trail.
- **Routes already on phones**: a trip day's route becomes its start and end places; other saved routes are deleted.

## Design
- **Model**: `TripStop` gains `point`, `detail`, `via` (pass through) and `line` (trail id, or an imported GPX line). Arrivals and skips are ride waypoints carrying the stop id, so day progress is derived and two phones cannot conflict. The current leg survives the app closing. Fits [collection sync](2026-11-28-collection-sync-design.md): additive fields.
- **Arrival** (pure, uses the motion state): radius clamp(2 × GPS accuracy, 75, 150 m) and stopped 45 s, or paused inside it, or within 300 m and stopped 3 min. Passing: entered the radius or came within 300 m, then 1 km closer to the next place. Other stops do nothing.
- **Leg edge cases** (`lib/legs.ts`, a row each in its test): a day's first place the ride starts inside counts at once, a lone or last one only after 1 km away (loop home); a trail start counts on entering the radius; places under 1.3 km apart pass by distance from the target; a lone GPS jump or a fix worse than 150 m is ignored; no countdown carries over an app restart.
- **Migration** (`lib/tripMigrate`): runs on stored trips (version 1), synced trips, restores and every start. It never drops what it cannot convert: a route that is unreadable or only on another phone stays on the day, unseen, until a phone that has it converts it. `myto-routes` is deleted straight after `runTripMigration()` returns true (`finishTripMigration`), or by Erase all, which first stops any link only that row knows of. Shared links move to `myto-shared-links` and are stopped one at a time under You, Privacy (`lib/stopSharing`).
- **Running it**: `store/legs` holds the plan, current place and question (`myto-legs`, this phone only; stop times and countdowns do not survive a restart). `LegHost` feeds it on the recorder's fixes and pauses; the 1 s clock runs only on screen, so a pause with the phone locked is judged on resume. After "not now" it asks again after a pause or 3 min still.
- **Choosing while stopped**: "Day's places" shows whenever the bike stands with no question open; its list also has **Stop guiding** (pick again to restart; "Off to X?" may ask after a later break, a pass-through never restarts by itself). A pass-through after the last destination is never asked about.
- **Detours**: while guided to a rescue or a chosen place nothing is judged, asked or shown; on return no countdown or approach carries over, so nothing is skipped by stale data.
- **Heard before it acts**: unless the live ride screen is showing, a question also goes out as a notification, before any countdown can answer it.
- **Imported track mid-ride**: the day plan is kept (`back`) and returns when the track ends, is declined, skipped or stopped.
- **Trail with no start**: looked up from the phone, then the website; a late answer re-aims only a ride under 300 m old. Without one, the planned trail's line is drawn and followed beside the legs (no off-route buzz while a leg guides elsewhere) and counts as arrived at its end.
- **Offline**: `lib/legDirections` keeps each leg's road (the newest 30) when the day starts and as the target changes; `useDirections` takes one ending within 150 m of the place when the first request fails; else bearing and distance.
- **Live screen**: guidance order is rescue, chosen place, leg, group meeting point (`lib/guideRoad`); a leg's line replaces the planned trail. A lone trail with no start on the phone and none fetched is followed without legs, as before.
- **Leaving the phone**: arrival and skip waypoints carry the rider's place names, so `submitRide` and `gpxForExport` drop every one (arrivals too).
