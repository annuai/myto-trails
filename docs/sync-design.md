# Sync design

Status: end-to-end encrypted sync (v2, below) is built with its screens, not yet deployed or checked on phones. Plaintext sync, described first, is built (rides, trips, to-dos; moments are accepted by the server but the phone has no moment store yet). Opt-in from You, Sync. Differences from the first design: one table `sync_record` with a `kind` column instead of four (migration `0050_sync.sql`); pull reads from the server clock with a 5 s overlap; the track is raw bytes at `PUT /sync/rides/{id}/track`; `DELETE /sync` erases the cloud copy; a ride forked by a two-phone edit gives the local copy the new id, so a trip that listed the old id now lists the other phone's version. Engine: `apps/mobile/src/lib/sync/` (pure, with a two-phone test), server: `apps/web/src/server/sync/`. Old tokens lack the `sync` scope until the rider signs in again. Original reasoning: it was not built because it needs new server tables and conflict handling that can only be tested against a real Postgres (the project tests against Supabase), and a sync that is mostly right loses riders' data. Build it with a test project available.

## Goal

A rider signs in on a second phone and sees their rides, trips, to-dos and moment notes; a lost phone does not lose a ride. Recording and everything else keep working with no network (local-first). Media stays on the phone until the rider opts in.

## What syncs, and what does not

| Syncs | Stays on the phone (first version) |
|---|---|
| Rides (track, stats, waypoints, `groupId`, `checkinId`) | Photos and voice files |
| Trips, days, stops | Documents, licence, vehicle, medical card |
| To-dos | Backup passphrase and tokens |
| Moment metadata (text, kind, time, place, `rideId`) | |
| Saved places (`saved_place`, v2 only; recent places stay on the phone) | |

Medical and document data stay local because the server stores emergency details unencrypted today (audit finding P5); do not widen that.

## Tables (additive migration, `0028_sync.sql`)

All keyed by `(user_id, id)` where `id` is the id the phone already uses (`rideId` from Phase 1), so no id translation is needed.

- `sync_ride(user_id, id, data jsonb, updated_at, deleted_at)`: `data` holds the ride without its raw points; the points go in object storage (R2) as one compressed object per ride, `track/<user>/<ride>`, and the row keeps only that key and a size (see the free-tier numbers).
- `sync_trip`, `sync_todo`, `sync_moment`: same shape.
- `sync_device(user_id, device_id, last_pull_at)`.
- Row level security stays "no policies"; the API filters by `user_id`, as every other table does.

## API (extends `/api/v1`, scope `sync`)

- `POST /sync/push` with `{ deviceId, changes: [{ kind, id, data, updatedAt, deleted? }] }`, at most 200 per call. Returns what was accepted and any conflicts.
- `GET /sync/pull?since=<server time>&kinds=...` returns changes made on other devices.
- A new scope `sync`; tokens made for the app get it. Rate limit per token like the other writes.

## Conflicts

- Per record, last writer wins on `updatedAt`, **except** a completed ride that was edited on two devices: keep both, name the second "(other phone)", and tell the rider. A ride is a record of something that happened; silently overwriting it is the one outcome to avoid.
- Deletes are soft (`deleted_at`) for 30 days so a deletion on one phone does not resurrect from another.

## Phone side

- A persisted outbox (the condition-report outbox is the pattern), flushed on foreground and every few minutes while online, with backoff.
- A visible "waiting to sync: 3" in Profile, not a spinner.
- First sync is opt-in with plain wording; the Profile disclaimer "stays on this device" changes at the same time.
- Pull applies changes through the same stores; `rideId` makes it idempotent.
- The rides store is saved in rows of 400k characters (`store/chunkedStorage.ts`): Android cannot read back a row over about 2 MB, so a synced ride list that size was written fine and read as empty on the next launch ("rides all gone"). The next sync puts them back (`held` delete, below). A row that cannot be read loads as empty and is reported to Sentry (tag `storage:unreadable`), since the error is otherwise swallowed.
- A pulled page is applied 25 changes at a time, one store write per chunk, with the progress saved after each (`runSync.ts`): a store write is a full write to phone storage, so one per item made a pull of 100 take over a minute, and a pull cut short started again. Deletes of things the phone never had are skipped, and a ride whose route is not on the server yet is left out and a full pull is retried next round.

## Free-tier numbers (check before building)

- A 3-hour ride at 1 point per second is about 10,800 points. At roughly 12 bytes per point after delta encoding and compression that is about 130 KB; budget 200 KB per ride.
- Supabase free is 500 MB of database. At 200 KB per ride that is 2,500 rides in total across all riders, which is small: tracks belong in object storage (R2), not Postgres. Hence the pointer design above.
- Set a per-rider quota (suggest 100 rides or 50 MB, whichever first) and say so in the app.

## Never believe a mass delete

A scan treats a synced item missing from its store as deleted, and every phone drops a ride the server calls deleted. A store that has not finished loading looks empty, so on 2026-11-20 one phone sent 49 deletes at launch. Now sync waits until every store is loaded (`SyncHost`, `syncNow`), and `scan` holds back a delete of 5 or more items that is over half of a kind (`held`, never sent). An empty record is never sent, and the server answers one as stale (the phone then takes the server's copy), so an empty sync cannot overwrite a real ride. A ride new to this phone's sync (for example restored from a backup) is sent dated now, not the day it was ridden: the delete waiting on the server is newer than the ride, and an older record loses to it and is removed again. A held delete also forgets those items' baseline and sets `fullPull`, so a phone that lost its ride list gets them back instead of showing none while sync says "up to date". The server's pull skips changes the asking phone made itself (`origin_device <>`), so rides recorded only on that phone cannot come back this way.

## Retention

A delete is a 30-day recycle bin: the row's data and the ride's R2 track are kept until the nightly purge drops the tombstone (`purge.ts`), and `npm run sync:restore` undoes it. Tombstones do not count toward the rider's quota. Soft-deleted rows purged after 30 days; `sync_device` rows after 90 days idle; everything for a rider removed by the existing account deletion (extend `account/delete.ts`).

## Encryption (`apps/mobile/src/lib/syncCrypto/`)

Used by the v2 engine below. Records, files and the keyring are sealed on the phone (XChaCha20-Poly1305, scrypt, HKDF); every context field is checked to hold no `|`, and a keyring from the server is refused below the default scrypt cost or above N=2^17, before any derivation. All randomness comes from `secureRandomBytes` (expo-crypto's `getRandomBytes` answers with Math.random in dev builds). Not covered: a server can replay an older record or keyring (an old passphrase still opens an old keyring), and delete markers are not authenticated.

## Shared v2 rules (`packages/domain/src/sync/`)

The app runs them only through the phone engine below (`legacy.ts` serves riders on plaintext sync). `registry.ts` lists the collections, limits and merge rule of each; `merge.ts` runs on the phone because the server cannot read records. An edit beats a delete (a tombstone carries no edit time, and a restored record is recoverable while a lost edit is not); a phone's change replaces its own earlier write, so a lost answer does not fork a ride; imported trip lines travel as a `track` file (`detachTripLines`), so long routes do not fill the 48 KB sealed record. A full pull sets `full` on every page, or paging below a purge point would ask for a resync forever. `memoryServer.ts` is the reference behaviour for the real server.

## Server v2 (`apps/web/src/server/sync/v2.ts`, migration `0051_sync_v2.sql`)

Served at `/api/v1/sync/v2` (apply the migration before deploying: the v1 push reads its tables). `v2.db.test.ts` runs the same random calls against it and the memory server. Beyond that: per-account ceilings (`ACCOUNT_CEILINGS`), since tombstones keep text; lock order `sync_account` then `app_user`; files to delete are listed in `sync_trash` and retried, as a signed upload address outlives its row. A first keyring freezes v1 for good, an erase included (`legacy_frozen_at`: or an old app would write plaintext again): push 409, pull empty, except `?frozen=read` for the phone doing the move, until retired. `legacy/retire` can only compare counts (ids differ; deletes count too, and are not purged while v1 rows wait), so v1 rows are kept 7 more days; `DELETE /sync/v2` removes them at once. Undoing a retire means clearing `legacy_retired_at` within those days.

## Phone engine v2 (`runSyncV2.ts`, `syncCoreV2.ts`, `migrateLegacy.ts`)

- A removal made through a store's own action is noted (`store/syncLocal` `removed`), and the held-delete guards let exactly those through: the last two contacts can go, a list that failed to load still comes back.
- Nothing local is removed except by a server delete, or a confirmed resync, of an item unchanged here; never while a store is unread, the key is locked or refused, or before the first full pull. Missing items are not sent as deletes when they are a one-record collection, most of a collection or of everything, or two or more that leave a store empty.
- A manifest names no key, so the key is re-checked after reading it (a replaced cloud copy lists none of this phone's records). A change is noted as sent before the request, so a lost answer followed by a delete still reaches the other phones. A full pull that outlives its round compares the manifest, because it is never asked to resync.
- A 429 keeps the place reached (writes used up: pulls carry on). A record refused for room waits an hour, since every push counts against the day's writes. A push is at most 50 changes, so its conflicts fit Vercel's 4.5 MB response.
- The migrating phone asks to retire plaintext only after finding every record the plaintext server held (and each ride route) in the cloud copy; otherwise the plaintext stays and the rider is told. After the freeze and before that, it reads the whole plaintext copy once more (`frozenRead`): what another phone wrote in between exists only there. That read removes nothing (a delete seen only there is not believed; a ride changed on both sides is kept twice). Setting up never writes plaintext (`pullOnly`).
- Deletes waiting in plaintext sync carry over and stand unless the cloud's copy is newer; an untouched carried-over copy going up for the first time gives way to a delete made elsewhere. A delete synced to the old server before the freeze that another phone never pulled can still come back from that phone.
- A ride route the old copy cannot give (missing or damaged, 3 tries) is moved without: sync runs, and the plaintext is kept, never retired, until the route is read or the ride deleted.
- Signing out forgets what was waiting, so signing in again can bring back items deleted since the last sync.
- Never downgrade a phone: the trips store stays at version 1 and sync state at version 2, which an older app cannot read.

## Bindings (`apps/mobile/src/lib/sync/bindings/`)

One per collection, registered by `SyncHost`. Rides, trips and to-dos go through the v1 adapters so hashes match and nothing forks on the move. A cleared licence, vehicle, medical record, bike or place is sent emptied (a marker in its store), and tombstones for one-record collections are ignored. Settings are stamped per field in `store/syncLocal.ts` as they change; a default nobody changed is left out (so a new phone cannot overwrite a choice), one changed before stamps is `at: 0`. Journal and document records carry `mediaBlob` once photo sync names their file: it is never dropped locally and no sync write deletes a file.

## Photos and voice notes (`lib/sync/media/`, `store/mediaQueue.ts`)

Owner's decision: opt-in, off by default, per phone, 100 MB per rider, meant to become paid (`canSyncMedia`, everyone for now); document photos follow the same switch. It runs after a record round, beside later ones. A name is written only onto a record in step with the server and only once `prepare` has reserved room (so a full cloud names nothing), the file goes up after that record, and the write is `derived`: dated like the record and losing to any other phone's edit or delete. A file made on a phone is never overwritten; only an untouched fetched copy is replaced. Photos over 1600 px go as a staged JPEG copy. Switching off stops both directions and leaves cloud files (no "remove photos" action: other phones keep the names and would send them back); deleting an entry frees its file after the 30-day tombstone. A new cloud copy turns the switch off. "Only on Wi-Fi" (on by default) asks `modules/network-kind`, which needs a native build; without it nothing moves while it is set. Not covered: transfers run only while the app is open, and a connection that changes mid-file finishes that file.

## Screens and the key on the phone (`app/sync*`, `store/syncKey.ts`, `lib/sync/setup.ts`)

- The data key and an unfinished recovery code sit in the Keychain (after first unlock, this device only, so not in backups) bound to a hash of the sign-in token, since the auth store has no rider id; any other sign-in, or an unreadable read, is "locked". The rider id sealed into the cloud copy comes from `GET /me` (`id`), so deploy the web app first. Sign-out, account delete and erase forget the key and reset sync. Erase signs out only after the cloud delete (8 s at most) and says when it could not be confirmed.
- A new keyring (new copy or new recovery code) stays in the Keychain with its code until the rider retypes the code's last group and the server has it, so an interruption loses neither. New riders are not offered plaintext sync; riders on it keep it until they set a passphrase.

## Not decided

Whether to ship sync before or after the public launch, and the quota numbers. Both need the owner.
