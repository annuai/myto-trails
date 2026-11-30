# The Ride contract (phone app)

Status: Phase 1 of the Rider OS change ([ADR 0008](adr/0008-rider-os-change-and-reversibility.md)). Everything here is on the phone; nothing is synced to the server.

A waypoint may carry `stopId` and `leg` (arrived, skipped, reopened): what happened to a trip day's place. Day progress is derived from these, so keep them wherever rides are stored or copied (journal columns `stop_id`, `leg`; [design](superpowers/specs/2026-11-28-trip-day-legs-design.md)).

## The id

A ride gets its `rideId` **when recording starts** (`recorderCore.start`). It is written into the crash-safe journal (`meta.ride_id` in `myto-ride-journal.db`) so it survives a kill and is restored by `recover()`. When the ride is saved, it becomes `Ride.id` (`finishCore` passes it to `addRide`). A recording from before ride ids has none, and `addRide` makes one as before.

`rideKey` (the ride's `startedAt`) is **kept**. Journal entries carry both. Nothing reads `rideId` yet; the Rider OS screens will, and the old screens keep using `rideKey` until the "contract" release.

## What points at a ride today

| From | How | Direction |
|---|---|---|
| Journal entry | `rideKey` (start time) and, new, `rideId` | entry → ride |
| Trip | `trip.rideIds[]`; a finished ride joins the active trip (`attachToActive`) | trip → ride. A ride's trip is found by searching trips for its id, not stored on the ride |
| Trail submission | `ride.submission`, `ride.clientId` | ride → submission |
| Group ride, check-in | `ride.groupId`, `ride.checkinId`, noted when the ride finishes (Phase 4), because the companion ends them as soon as recording stops | ride → server group / check-in id |
| Ride event | `group_ride.event_id` on the server; the phone keeps only the group session (`id`, `code`, `role`) once the host starts the event and the rider joins | event → group ride (server) |
| Moment's place | `entry.lat`, `entry.lng` when the phone had a fix from the last two minutes (Phase 3) | entry → place |

## Not linked yet (and where it is planned)

| Link | Phase |
|---|---|
| To-do ↔ ride (a ride's checklist) | 2 |
| Bike ↔ ride (and one bike instead of two) | 1 follow-up / 5 |
| Plan → group ride carries the trip, not just its name | 4 follow-up |
| Waypoint ↔ journal entry (a moment tied to a waypoint) | 3 follow-up |

## States

A ride has no stored status. What exists is derived: the recorder is `idle` or `running` (and `paused`); a trip is `logged | upcoming | ready | active | done | missed`; a ride is "contributed" when `ride.submission` is set. A stored `draft | planned | active | completed | contributed` status is added with the plan object in Phase 2, when something reads it.

Distance across a pause: ground covered while paused (a rider who forgot to resume) counts if the straight line to the first fix after resuming is 2 km or less (`BRIDGE_MAX_M`, lib/track.ts); no line is drawn across it. A longer jump is a lift, not riding, and is not counted.

## Existing data

On start, `runRideIdMigration` gives older journal entries the id of the ride that started at their `rideKey`. If any entry needs it, it first writes `journal-before-ride-ids-<time>.json` (the entries as they were) to the app's document folder. If that copy cannot be written, nothing is changed and the next start tries again. It does not run in the browser test build.

## Going back

`rideId` is optional on journal entries and the journal meta, and the SQLite column is added only if missing, so the 0.8 app (`legacy/0.8-companion`) should read this data unchanged: it ignores the extra field and column. This is from reading the code; it has not been tested by opening this data in a 0.8 build.

## Home-screen widget

One `expo-widgets` widget, `QuickActions` (iOS small, medium and large; Android one row of four tiles that stretch to the widget, from 250 x 110 dp): large icon tiles for Start/Pause/Resume, SOS, Group, Check-in. Buttons are `myto://` links (`QUICK_LINKS`, lib/quickWidget.ts; a test checks each is a real `app/` route) or the ride card's own `ride.pause`/`ride.resume` events. The app pushes state from `QuickWidgetHost`; the iOS and Android layouts are separate `.tokens` files named in `app.json`. The iOS body must set `containerBackground(.., 'widget')`: without it iOS 17+ shows "Please adopt containerBackground API", and tapping that opened an Apple docs URL as an unmatched `myto:///documentation/widgetkit/...` route. expo-widgets gives Android no widget size and its renderer (Glance) ignored `weight`, so `patches/expo-widgets` makes a weighted Row or Column child take an equal share; that is what makes the one Android layout responsive. Android icons are the app's Lucide icons rasterised to `res/drawable-xxhdpi/ic_widget_*.png`. `android/` is hand-made, so the provider, `res/xml` info, strings and manifest receiver are written by hand, not by prebuild. SOS is the ride's sheet while recording; idle it opens emergency contacts. Android seen on a device (Nothing A015); iOS not re-checked.

**Android ride card** (`features/rideSurface/RideCard.tokens.tsx`, a custom notification): sits on the shade like a native card, brand red only on the Myto mark and Pause, colours follow the phone's light or dark shade. Glance ignores `spacedBy`/`spaceBetween`, so gaps are Spacers; collapsed has about 260 dp beside Android's icon and arrow, so it is two short lines and two small buttons. Android 13+ lets a swipe remove even an ongoing notification (only media players are exempt), so `patches/expo-widgets` gives an ongoing card a delete intent that posts it again; the app's own cancel at ride end does not fire it. The notification icon for every app notification is the Myto mark (`res/drawable-*/ic_stat_myto.png`, manifest meta-data). Seen on a device (Nothing A015, dark shade); light shade not checked.

## Destination during a ride

The ride screen's search button sets where to go. A group's leader sets the group's destination (`group_ride.regroup_*`, synced to everyone); anyone else sets a place for themselves only, which the leader's next change drops. A rider's own place overrides a loaded trail (`lib/guideRoad.ts`); "Stop guiding" returns to the trail. The destination belongs to the group ride, not the leader: handing over the lead keeps it, and only the leader's "Remove" or ending the group clears it. This phone's `group.role` follows its own entry in the synced riders (`roleFromRiders`), so the control moves with the lead. Searching is shut while the bike moves, as for a note.
