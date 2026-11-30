# Collection sync: notes, photos, to-dos and everything after them

Status: **built except photo and voice sync, not deployed or checked on phones** (2026-11-28). What ships today: [sync-design](../../sync-design.md).

## Intent
Sync all of a rider's data across phones, where a new data type is a registration, not a new table, column or endpoint. Free tier only (ADR 0002).

Not goals: live collaboration, replacing the encrypted backup file, replacing the phone's stores with a database.

## Today
One generic table `sync_record(kind, id, data ≤16 KB, …)` and a generic change finder. Synced: rides (track in R2), trips, to-dos. The server accepts `moment` but the phone sends none. Hard-coded per type: the kind CHECK, track columns, the ride fork rule and quota, one hand-written adapter each.
Not synced: journal notes, photos and voice; profile, SOS contacts, medical, documents; Home/Work; saved routes; fuel; badges; settings. Tokens, queues and caches should never sync.

## Approaches
| | Cost of a new type | Trade-off |
|---|---|---|
| A. Extend per entity | migration + domain + server + adapter | grows into special cases |
| **B. Generic collections (recommended)** | one registry entry + one store binding | keeps the tested engine and its mass-delete guards; one migration |
| C. PowerSync, ElectricSQL, Replicache | schema + rules | rewrites the stores; free tiers are capped or need a long-running service Vercel cannot host |

## Design (B)
- **Registry** (`packages/domain/src/sync/`): `{name, version, fields: {field: sinceVersion}, validate, merge, blobs, privacy: 'plain'|'e2e', maxRecordBytes, quota, minWriteVersion}`. Server and phone both read it. `bindCollection(store, {idField, localOnly})` replaces the adapters.
- **Envelope**: `{collection, id, v, data | enc, updatedAt, baseSeq, deleted, blobs[]}`; ids stay the phone's.
- **Cursor**: a per-user `seq` counter bumped inside the push transaction (push already locks the user row), replacing the timestamp cursor and its 5 s overlap. One `POST /api/v1/sync/v2` pushes and pulls.
- **Conflicts**: server only checks `baseSeq`; the phone merges and retries, so it works on encrypted data. Rides fork; trips, to-dos, fuel, routes are last-writer-wins; settings merge per field; badges only grow; journal captions LWW, media immutable.
- **Old apps**: additive changes only; the server keeps fields an older writer does not know; encrypted collections go read-only below `minWriteVersion`. A breaking change is a new collection.
- **Blobs** (photos, voice, tracks, large routes): content-addressed `blob/<user>/<sha256>`; `prepare` returns signed R2 PUTs for missing hashes, `commit` verifies size and type (the club-photo pattern). Records sync before media. **Photo sync is off by default and a paid-tier feature** (decided 2026-11-28): one entitlement check (`canSyncPhotos`, read by phone and server) that says yes to everyone until the paid tier is live; the rider still has to switch it on. Sync copy ~1600 px (~300 KB); originals stay on the phone. Wi-Fi-only option. Unreferenced blobs purged after a day.
- **Deletes**: 30-day tombstones; a phone older than the oldest kept change gets a manifest and removes only items in its baseline that are missing. Held-delete guard stays.
- **Privacy**: profile, contacts, medical, places and documents are encrypted on the phone with a key wrapped by a sync passphrase (reuse `lib/backup/crypto.ts`); AAD binds user, collection, id, version. A lost passphrase loses only the cloud copy.
- **Migration**: add `seq`, `schema_v`, `blob_refs`; backfill; swap the kind CHECK for a name pattern; legacy endpoints and cursor keep working.
- **Account delete and purge**: collect blob keys first, cascade rows, delete objects.
- **Limits** (per token): 120 sync calls and 300 blob prepares an hour, 200 MB new media and 5,000 writes a day.

## Free-tier capacity (estimates; check current limits)
- Supabase 500 MB, ~300 MB for sync, ~0.5 MB per rider: about 600 riders.
- R2: with 6 GB for sync and ~75 MB per rider (100 tracks + 200 photos): about **80 riders**. Media is the limit, so photo sync needs a quota and opt-in.
- Vercel: ~40 calls per rider per day.

## Testing
Property tests per merge rule; an N-phone convergence fuzz with offline gaps; held-delete and resync regressions; old-app/new-app compatibility on one migrated database; one two-simulator run per phase.

## Phases (each ships alone)
1. Registry, migration, v2 endpoint, port rides/trips/to-dos with no behaviour change.
2. Journal notes, fuel, settings, badges, small routes.
3. Blobs: photos, voice, tracks, large routes, quotas, usage screen.
4. Encrypted collections: profile, contacts, medical, places, documents.
5. Resync manifest, rate limits, deletion audit.

## Open decisions
1. Photo quota per rider, and do voice notes follow the photo rule? (Decided: off by default, paid tier, open to all until it launches.)
2. Sensitive data: sync encrypted behind a passphrase, or keep on the phone?
3. Journal: encrypted or plain?
4. Before or after public launch, and is Supabase free (no backups, pauses when idle) acceptable for the cloud copy?
