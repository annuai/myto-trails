// Encrypted sync (v2): records, the keyring, files, and the move off plaintext. The reference behaviour is the in-memory server in
// packages/domain/src/sync/memoryServer.ts; docs/sync-design.md owns the rules. Every query here is filtered by `user_id`.
//
// Lock order, everywhere: the rider's `sync_account` row, then their `app_user` row. Any other order deadlocks with account
// deletion, whose cascade reaches `sync_account`.

import { randomUUID } from "node:crypto";
import {
  SYNC_V2_LIMITS, canSyncMedia, decideV2,
  type SyncBlobClass, type SyncCollection, type SyncV2BlobPrepare, type SyncV2BlobPrepared, type SyncV2Item, type SyncV2KeyringPut,
  type SyncV2KeyringRecord, type SyncV2Manifest, type SyncV2PushResult, type SyncV2Request, type SyncV2Response, type SyncV2Usage,
} from "@moto-trails/domain";
import type { Sql, TransactionSql } from "postgres";
import type { StorageProvider } from "../storage";
import { buildObjectKey } from "../storage/keys";
import { UPLOAD_GRACE_MS, removeNow, trashObjects } from "./trash";

type Db = Sql | TransactionSql;

/**
 * Ceilings for one rider that no honest phone reaches. The per-collection quotas count only live records, and a tombstone keeps
 * its text, so without these one account could fill the free database (500 MB) by writing and deleting.
 */
export const ACCOUNT_CEILINGS = { records: 20_000, encBytes: 50 * 1024 * 1024, files: 5000 };
/** How long a signed upload or download address lives. Must stay under trash.ts UPLOAD_GRACE_MS. */
const UPLOAD_URL_SECONDS = 900;
const DOWNLOAD_URL_SECONDS = 900;
const FILE_TYPE = "application/octet-stream";
const DAY_SECONDS = 86_400;

/** The rider has used up a rate limit. */
export class SyncRateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncRateError";
  }
}

/** Counts `n` against a fixed window, only when it still fits, so refused calls do not use the allowance up. */
export async function spend(db: Db, key: string, n: number, limit: number, windowSeconds: number): Promise<boolean> {
  if (n <= 0) return true;
  if (n > limit) return false;
  const rows = await db`
    insert into rate_limit (key, window_start, count)
    values (${key}, to_timestamp(floor(extract(epoch from now()) / ${windowSeconds}::int) * ${windowSeconds}::int), ${n})
    on conflict (key, window_start) do update set count = rate_limit.count + excluded.count where rate_limit.count + excluded.count <= ${limit}::int
    returning count`;
  return rows.length > 0;
}

type ItemRow = { c: SyncCollection; id: string; seq: number; v: number; origin_device: string; enc: string | null; blob_refs: string[]; deleted_at: Date | null };

const wire = (r: ItemRow): SyncV2Item => {
  const head = { c: r.c, id: r.id, seq: r.seq, v: r.v, device: r.origin_device };
  return r.deleted_at !== null ? { ...head, deleted: true } : { ...head, deleted: false, enc: r.enc!, blobs: r.blob_refs };
};

/** Locks the rider's account row, if they have one, for the rest of the transaction. */
async function lockAccount(tx: TransactionSql, userId: string) {
  const [a] = await tx<{ seq: number; purged_seq: number; key_id: string | null; keyring_version: number; legacy_retired_at: Date | null }[]>`
    select seq::float8 as seq, purged_seq::float8 as purged_seq, key_id, keyring_version, legacy_retired_at
    from sync_account where user_id = ${userId} for update`;
  return a;
}

/** Creates the account row outside any transaction, so the lock that follows has a row to take. */
const ensureAccount = (sql: Sql, userId: string) => sql`insert into sync_account (user_id) values (${userId}) on conflict (user_id) do nothing`;

/** Excludes the plaintext push (which takes `for update`) without blocking the foreign-key checks of other inserts. */
const lockUser = (tx: TransactionSql, userId: string) => tx`select id from app_user where id = ${userId} for no key update`;

// ---------------------------------------------------------------------------------------------------------------- records

export type SyncV2Outcome = { ok: true; response: SyncV2Response } | { ok: false; error: "key_changed" | "no_keyring" };

/** `POST /sync/v2`: applies the pushed changes and answers with the next page, in one transaction under the account lock. */
export async function syncRecords(sql: Sql, userId: string, req: SyncV2Request): Promise<SyncV2Outcome> {
  return sql.begin(async (tx): Promise<SyncV2Outcome> => {
    const account = await lockAccount(tx, userId);
    if (!account?.key_id) return { ok: false, error: "no_keyring" };
    if (account.key_id !== req.keyId) return { ok: false, error: "key_changed" };
    // Checked before the push: a phone that missed purged deletes would otherwise write against records it does not know are gone.
    if (!req.full && req.since < account.purged_seq) return { ok: true, response: { results: [], changes: [], cursor: req.since, more: false, resync: true } };

    let seq = account.seq;
    const results: SyncV2PushResult[] = [];
    if (req.push.length > 0) {
      const stored = new Map((await tx<ItemRow[]>`
        select i.collection as c, i.id, i.seq::float8 as seq, i.v, i.origin_device, i.enc, i.blob_refs, i.deleted_at
        from sync_item i
        join unnest(${req.push.map((x) => x.c)}::text[], ${req.push.map((x) => x.id)}::text[]) as p(c, id) on p.c = i.collection and p.id = i.id
        where i.user_id = ${userId}`).map((r) => [`${r.c}:${r.id}`, r]));
      const live = new Map((await tx<{ c: string; n: number }[]>`
        select collection as c, count(*)::int as n from sync_item where user_id = ${userId} and deleted_at is null group by collection`).map((r) => [r.c, r.n]));
      const [total] = await tx<{ records: number; bytes: number }[]>`
        select count(*)::int as records, coalesce(sum(octet_length(enc)), 0)::float8 as bytes from sync_item where user_id = ${userId}`;
      let { records, bytes } = total!;

      for (const change of req.push) {
        const ref = { c: change.c, id: change.id };
        const old = stored.get(`${change.c}:${change.id}`) ?? null;
        const head = old ? { seq: old.seq, v: old.v, deleted: old.deleted_at !== null } : null;
        const decision = decideV2(head, change, { liveCount: live.get(change.c) ?? 0 });
        if (decision === "conflict") { results.push({ ...ref, status: decision, current: wire(old!) }); continue; }
        if (decision === "upgrade") { results.push({ ...ref, status: decision, currentV: old!.v }); continue; }
        if (decision !== "accept") { results.push({ ...ref, status: decision }); continue; }

        const grows = change.deleted ? 0 : change.enc.length - (old?.enc?.length ?? 0);
        // A delete of a stored record is always taken: it adds nothing and is how a rider gets back under a ceiling.
        if ((!old && records >= ACCOUNT_CEILINGS.records) || (grows > 0 && bytes + grows > ACCOUNT_CEILINGS.encBytes)) {
          results.push({ ...ref, status: "quota" });
          continue;
        }

        seq += 1;
        // A delete keeps the stored text and files, for the recycle bin.
        await tx`
          insert into sync_item (user_id, collection, id, seq, v, enc, blob_refs, origin_device, deleted_at)
          values (${userId}, ${change.c}, ${change.id}, ${seq}, ${change.v}, ${change.deleted ? null : change.enc},
            ${change.deleted ? [] : change.blobs}::text[], ${req.deviceId}, ${change.deleted ? tx`now()` : null})
          on conflict (user_id, collection, id) do update set
            seq = excluded.seq, v = excluded.v, origin_device = excluded.origin_device, deleted_at = excluded.deleted_at,
            enc = case when excluded.deleted_at is null then excluded.enc else sync_item.enc end,
            blob_refs = case when excluded.deleted_at is null then excluded.blob_refs else sync_item.blob_refs end`;

        if (!old) records += 1;
        bytes += grows;
        const wasLive = head !== null && !head.deleted;
        if (wasLive === change.deleted) live.set(change.c, (live.get(change.c) ?? 0) + (change.deleted ? -1 : 1));
        results.push({ ...ref, status: "accepted", seq });
      }
      if (seq !== account.seq) await tx`update sync_account set seq = ${seq} where user_id = ${userId}`;
    }

    // One row past the limit shows whether another page waits. `fits` is true for a prefix: the running size only grows.
    const rows = await tx<(ItemRow & { fits: boolean })[]>`
      select c, id, seq::float8 as seq, v, origin_device, case when fits then enc end as enc, blob_refs, deleted_at, fits
      from (
        select *, (n <= ${req.limit}::int and (n = 1 or chars <= ${SYNC_V2_LIMITS.maxPullChars}::int)) as fits
        from (
          select *, row_number() over (order by seq) as n, sum(case when deleted_at is null then length(enc) else 0 end) over (order by seq) as chars
          from (
            select collection as c, id, seq, v, origin_device, enc, blob_refs, deleted_at from sync_item
            where user_id = ${userId} and seq > ${req.since} and (${req.full}::boolean or origin_device <> ${req.deviceId})
            order by seq limit ${req.limit + 1}
          ) candidates
        ) sized
      ) marked
      order by seq`;
    const page = rows.filter((r) => r.fits);
    const more = page.length < rows.length;
    // With nothing left, the cursor goes to the latest seq: nothing can commit below it while the account is locked.
    return { ok: true, response: { results, changes: page.map(wire), cursor: more ? page.at(-1)!.seq : seq, more, resync: false } };
  }) as Promise<SyncV2Outcome>;
}

/** `GET /sync/v2/manifest`: the live records, oldest change first. */
export async function getManifest(sql: Db, userId: string, after: number, limit: number = SYNC_V2_LIMITS.manifestPage): Promise<SyncV2Manifest> {
  const rows = await sql<{ c: SyncCollection; id: string; seq: number }[]>`
    select collection as c, id, seq::float8 as seq from sync_item
    where user_id = ${userId} and deleted_at is null and seq > ${after} order by seq limit ${limit + 1}`;
  const items = rows.slice(0, limit).map((r) => ({ c: r.c, id: r.id, seq: r.seq }));
  return { items, next: rows.length > limit ? items.at(-1)!.seq : null };
}

// ---------------------------------------------------------------------------------------------------------------- keyring

/** The rider's keyring as stored, or null when there is no cloud copy. */
export async function getKeyring(sql: Db, userId: string): Promise<SyncV2KeyringRecord | null> {
  const [r] = await sql<{ key_id: string; keyring_version: number; keyring: Record<string, unknown> }[]>`
    select key_id, keyring_version, keyring from sync_account where user_id = ${userId} and key_id is not null`;
  return r ? { keyId: r.key_id, version: r.keyring_version, keyring: r.keyring } : null;
}

export type KeyringPutResult = { ok: true; version: number } | { ok: false; error: "version_conflict" | "key_changed" };

/** Stores a keyring, only from the version it was read at, and never with another key. Creating one freezes plaintext sync. */
export async function putKeyring(sql: Sql, userId: string, i: SyncV2KeyringPut): Promise<KeyringPutResult> {
  await ensureAccount(sql, userId);
  return sql.begin(async (tx): Promise<KeyringPutResult> => {
    const account = await lockAccount(tx, userId);
    // A plaintext push in flight finishes first; the next one sees the keyring.
    await lockUser(tx, userId);
    if (!account) return { ok: false, error: "version_conflict" };
    if (account.key_id && account.key_id !== i.keyId) return { ok: false, error: "key_changed" };
    if (i.ifVersion !== (account.key_id ? account.keyring_version : 0)) return { ok: false, error: "version_conflict" };
    await tx`update sync_account set key_id = ${i.keyId}, keyring = ${tx.json(i.keyring as never)}, keyring_version = ${i.ifVersion + 1},
      legacy_frozen_at = coalesce(legacy_frozen_at, now()) where user_id = ${userId}`;
    return { ok: true, version: i.ifVersion + 1 };
  }) as Promise<KeyringPutResult>;
}

// ---------------------------------------------------------------------------------------------------------------- files

type BlobRow = { blob_id: string; class: SyncBlobClass; bytes: number; state: "pending" | "ready"; object_key: string };
type Planned = { id: string } & ({ status: "upload"; key: string; bytes: number } | { status: "ready" | "over_quota" | "too_large" });

/**
 * `POST /sync/v2/blobs/prepare`: reserves quota for each missing file and signs its upload. Pending files count, and the account
 * lock is held, so two calls cannot both take the last of the quota.
 */
export async function prepareBlobs(sql: Sql, storage: StorageProvider, i: { userId: string; tokenId: string; items: SyncV2BlobPrepare["items"] }): Promise<SyncV2BlobPrepared[]> {
  await ensureAccount(sql, i.userId);
  const trashed: string[] = [];
  const planned = await sql.begin(async (tx): Promise<Planned[]> => {
    await lockAccount(tx, i.userId);
    const files = new Map((await tx<BlobRow[]>`select blob_id, class, bytes, state, object_key from sync_blob where user_id = ${i.userId}`).map((r) => [r.blob_id, r]));
    const used = (cls: SyncBlobClass, except: string) => [...files.values()].reduce((n, f) => (f.class === cls && f.blob_id !== except ? n + f.bytes : n), 0);
    const quota = (cls: SyncBlobClass) => (cls === "media" && !canSyncMedia() ? 0 : SYNC_V2_LIMITS.blobQuotaBytes[cls]);
    const fresh: Record<SyncBlobClass, number> = { track: 0, media: 0 };
    const out: Planned[] = [];

    for (const f of i.items) {
      const old = files.get(f.id);
      if (old?.state === "ready") {
        // The caller is about to refer to it, so the orphan purge waits another day.
        await tx`update sync_blob set created_at = now() where user_id = ${i.userId} and blob_id = ${f.id}`;
        out.push({ id: f.id, status: "ready" });
        continue;
      }
      if (f.bytes > SYNC_V2_LIMITS.maxBlobBytes) { out.push({ id: f.id, status: "too_large" }); continue; }
      if (used(f.class, f.id) + f.bytes > quota(f.class) || (!old && files.size >= ACCOUNT_CEILINGS.files)) { out.push({ id: f.id, status: "over_quota" }); continue; }
      // A new size or class gets a new object: otherwise a large upload through the old address could sit under a small reservation.
      const keep = old !== undefined && old.bytes === f.bytes && old.class === f.class;
      const key = keep ? old.object_key : buildObjectKey({ kind: "sync", ownerId: i.userId, objectId: randomUUID(), ext: "bin" });
      if (!keep) fresh[f.class] += f.bytes;
      if (old && !keep) trashed.push(old.object_key);
      await tx`
        insert into sync_blob (user_id, blob_id, class, bytes, object_key) values (${i.userId}, ${f.id}, ${f.class}, ${f.bytes}, ${key})
        on conflict (user_id, blob_id) do update set class = excluded.class, bytes = excluded.bytes, object_key = excluded.object_key, created_at = now()`;
      files.set(f.id, { blob_id: f.id, class: f.class, bytes: f.bytes, state: "pending", object_key: key });
      out.push({ id: f.id, status: "upload", key, bytes: f.bytes });
    }
    await trashObjects(tx, trashed, new Date(Date.now() + UPLOAD_GRACE_MS));
    // Thrown, so the reservations above are rolled back with it.
    for (const cls of ["track", "media"] as const) {
      if (!(await spend(tx, `sync2:bytes:${cls}:${i.tokenId}`, fresh[cls], SYNC_V2_LIMITS.rate.newMediaBytesPerDay, DAY_SECONDS))) {
        throw new SyncRateError("That is the most that can be uploaded in a day. The rest will sync tomorrow.");
      }
    }
    return out;
  }) as Planned[];
  await removeNow(storage, trashed);

  return Promise.all(planned.map(async (p): Promise<SyncV2BlobPrepared> => {
    if (p.status !== "upload") return { id: p.id, status: p.status };
    const target = await storage.createUploadUrl({ bucket: "originals", key: p.key, contentType: FILE_TYPE, sizeBytes: p.bytes, expiresInSeconds: UPLOAD_URL_SECONDS });
    return { id: p.id, status: "upload", url: target.url };
  }));
}

/** `POST /sync/v2/blobs/commit`: marks a file ready once storage holds it at the reserved size. */
export async function commitBlob(sql: Sql, storage: StorageProvider, userId: string, id: string): Promise<"ok" | "missing"> {
  const [f] = await sql<BlobRow[]>`select blob_id, class, bytes, state, object_key from sync_blob where user_id = ${userId} and blob_id = ${id}`;
  if (!f) return "missing";
  if (f.state === "ready") return "ok";
  const head = await storage.head("originals", f.object_key);
  if (!head || head.sizeBytes !== f.bytes) return "missing";
  // The key and size are matched again: the reservation may have changed or gone while storage was being asked.
  const done = await sql`
    update sync_blob set state = 'ready', committed_at = now()
    where user_id = ${userId} and blob_id = ${id} and object_key = ${f.object_key} and bytes = ${f.bytes} returning blob_id`;
  return done.length ? "ok" : "missing";
}

/** A short-lived download address for one of the rider's stored files, or null. */
export async function blobDownload(sql: Db, storage: StorageProvider, userId: string, id: string): Promise<{ url: string; bytes: number } | null> {
  const [f] = await sql<{ object_key: string; bytes: number }[]>`select object_key, bytes from sync_blob where user_id = ${userId} and blob_id = ${id} and state = 'ready'`;
  if (!f) return null;
  return { url: await storage.createDownloadUrl({ bucket: "originals", key: f.object_key, expiresInSeconds: DOWNLOAD_URL_SECONDS }), bytes: f.bytes };
}

/** `GET /sync/v2/usage`. */
export async function getUsageV2(sql: Db, userId: string): Promise<SyncV2Usage> {
  const counts = await sql<{ c: SyncCollection; n: number }[]>`
    select collection as c, count(*)::int as n from sync_item where user_id = ${userId} and deleted_at is null group by collection`;
  const sizes = await sql<{ class: SyncBlobClass; n: number }[]>`
    select class, sum(bytes)::float8 as n from sync_blob where user_id = ${userId} group by class`;
  const bytes: Record<SyncBlobClass, number> = { track: 0, media: 0 };
  for (const s of sizes) bytes[s.class] = s.n;
  return { counts: Object.fromEntries(counts.map((r) => [r.c, r.n])), bytes, maxBytes: { ...SYNC_V2_LIMITS.blobQuotaBytes } };
}

// ---------------------------------------------------------------------------------------------------------------- erase, retire, restore

/**
 * "Delete my cloud copy": every record, file and the keyring, and any plaintext data still waiting. `seq` keeps counting and
 * plaintext stays frozen (`legacy_frozen_at`). The phones keep their own data.
 */
export async function eraseSyncV2(sql: Sql, storage: StorageProvider, userId: string): Promise<void> {
  const keys = await sql.begin(async (tx): Promise<string[]> => {
    await lockAccount(tx, userId);
    await lockUser(tx, userId);
    const files = await tx<{ key: string }[]>`delete from sync_blob where user_id = ${userId} returning object_key as key`;
    const tracks = await tx<{ key: string | null }[]>`delete from sync_record where user_id = ${userId} returning track_key as key`;
    await tx`delete from sync_device where user_id = ${userId}`;
    await tx`delete from sync_item where user_id = ${userId}`;
    await tx`update sync_account set key_id = null, keyring = null, keyring_version = 0, legacy_retired_at = null where user_id = ${userId}`;
    const all = [...files, ...tracks].flatMap((r) => (r.key ? [r.key] : []));
    await trashObjects(tx, all, new Date(Date.now() + UPLOAD_GRACE_MS));
    return all;
  }) as string[];
  await removeNow(storage, keys);
}

/** The collection each plaintext kind moves to. */
const MOVES_TO: Record<string, SyncCollection> = { ride: "ride", trip: "trip", todo: "todo", moment: "journal_entry" };

export type RetireResult =
  | { ok: true; retiredAt: string }
  | { ok: false; reason: "no_keyring" }
  /** Something that exists in plaintext is not yet in the encrypted copy. Nothing was marked. */
  | { ok: false; reason: "not_migrated"; missing: { what: string; legacy: number; synced: number }[]; filesWaiting: number };

/**
 * Marks the rider's plaintext data as moved, only when the encrypted copy accounts for at least as much: per collection, as many
 * records, deleted ones included, as there are live plaintext ones (a record deleted during the move may reach v2 only as a delete);
 * as many rides with a stored track, or deleted, as there are plaintext tracks; and no live ride or trip still waiting for a file. The
 * ids differ between the two copies, so this is a count, a backstop to the phone's own check, and the 7-day grace before the purge is
 * what covers the rest. The purge keeps v2 deletes while plaintext waits, or these counts would fall again.
 */
export async function retireLegacy(sql: Sql, userId: string): Promise<RetireResult> {
  return sql.begin(async (tx): Promise<RetireResult> => {
    const account = await lockAccount(tx, userId);
    if (!account?.key_id) return { ok: false, reason: "no_keyring" };
    await lockUser(tx, userId);
    if (account.legacy_retired_at) return { ok: true, retiredAt: account.legacy_retired_at.toISOString() };

    const legacy = await tx<{ kind: string; n: number; tracks: number }[]>`
      select kind, count(*)::int as n, count(track_key)::int as tracks from sync_record where user_id = ${userId} and deleted_at is null group by kind`;
    const held = new Map((await tx<{ c: string; n: number }[]>`
      select collection as c, count(*)::int as n from sync_item where user_id = ${userId} group by collection`).map((r) => [r.c, r.n]));
    const missing: { what: string; legacy: number; synced: number }[] = legacy.flatMap((l) => {
      const synced = held.get(MOVES_TO[l.kind]!) ?? 0;
      return synced < l.n ? [{ what: MOVES_TO[l.kind]!, legacy: l.n, synced }] : [];
    });

    const tracks = legacy.reduce((n, l) => n + l.tracks, 0);
    const [files] = await tx<{ with_track: number; waiting: number }[]>`
      select
        count(*) filter (where i.collection = 'ride' and (i.deleted_at is not null or (cardinality(i.blob_refs) > 0 and not exists (
          select 1 from unnest(i.blob_refs) r where not exists (
            select 1 from sync_blob b where b.user_id = ${userId} and b.blob_id = r and b.state = 'ready' and b.class = 'track')))))::int as with_track,
        count(*) filter (where i.deleted_at is null and exists (
          select 1 from unnest(i.blob_refs) r where not exists (
            select 1 from sync_blob b where b.user_id = ${userId} and b.blob_id = r and b.state = 'ready')))::int as waiting
      from sync_item i where i.user_id = ${userId} and i.collection in ('ride', 'trip')`;
    if (files!.with_track < tracks) missing.push({ what: "ride_track", legacy: tracks, synced: files!.with_track });
    if (missing.length > 0 || files!.waiting > 0) return { ok: false, reason: "not_migrated", missing, filesWaiting: files!.waiting };

    const [done] = await tx<{ at: Date }[]>`update sync_account set legacy_retired_at = now() where user_id = ${userId} returning legacy_retired_at as at`;
    return { ok: true, retiredAt: done!.at.toISOString() };
  }) as Promise<RetireResult>;
}

export type Restorable = { c: string; id: string; deletedAt: Date; files: number };

/**
 * Undoes deletes still in the 30-day recycle bin (scripts/sync-restore.mts). Each restored record gets a new seq, so every phone
 * pulls it, the one that deleted it included. Lists only unless `apply`.
 */
export async function restoreDeleted(sql: Sql, i: { userId: string; since: Date; collection?: string; apply: boolean }): Promise<Restorable[]> {
  return sql.begin(async (tx): Promise<Restorable[]> => {
    const account = await lockAccount(tx, i.userId);
    if (!account?.key_id) return [];
    const rows = await tx<Restorable[]>`
      select collection as c, id, deleted_at as "deletedAt", cardinality(blob_refs) as files from sync_item
      where user_id = ${i.userId} and deleted_at >= ${i.since} and enc is not null and (${i.collection ?? null}::text is null or collection = ${i.collection ?? null})
      order by seq`;
    if (i.apply && rows.length > 0) {
      let seq = account.seq;
      for (const r of rows) {
        await tx`update sync_item set deleted_at = null, seq = ${++seq}, origin_device = 'restore-script' where user_id = ${i.userId} and collection = ${r.c} and id = ${r.id}`;
      }
      await tx`update sync_account set seq = ${seq} where user_id = ${i.userId}`;
    }
    return [...rows];
  }) as Promise<Restorable[]>;
}
