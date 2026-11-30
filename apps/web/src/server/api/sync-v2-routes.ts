// API routes of encrypted sync (v2). Bodies are parsed by the shared domain package, and the types of requests and answers are
// there too (packages/domain/src/sync/v2.ts). The rules are in docs/sync-design.md.

import {
  SYNC_V2_LIMITS, isSyncOpaqueId, parseSyncV2BlobPrepare, parseSyncV2KeyringPut, parseSyncV2Request, type SyncParsed, type SyncV2ErrorCode,
} from "@moto-trails/domain";
import {
  SyncRateError, blobDownload, commitBlob, eraseSyncV2, getKeyring, getManifest, getUsageV2, prepareBlobs, putKeyring, retireLegacy, spend, syncRecords,
} from "../sync/v2";
import { ApiError, fail, ok, type Ctx, type RouteDef } from "./http";

const bad = (m: string) => new ApiError(400, "invalid_request", m);
const noContent = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
const limited = (m = "Too many syncs. This phone will try again later.") => new ApiError(429, "rate_limited", m);
const MESSAGES: Record<Exclude<SyncV2ErrorCode, "invalid_request">, string> = {
  no_keyring: "There is no cloud copy.",
  key_changed: "The cloud copy has a different key.",
};
const NOT_FOUND = "No such file.";

function read<T>(parsed: SyncParsed<T>): T {
  if (!parsed.ok) throw bad(parsed.error);
  return parsed.value;
}

/** Counts one call against a per-token hourly limit. */
async function hourly(c: Ctx, name: string, limit: number): Promise<void> {
  const [hit] = await c.sql`select rate_limit_hit(${`sync2:${name}:${c.auth!.tokenId}`}, ${limit}, 3600) as ok`;
  if (!hit!.ok) throw limited();
}

/** The encrypted sync routes, registered by the router in routes.ts. */
export const syncV2Routes: RouteDef[] = [
  {
    method: "POST", path: "/sync/v2", access: "sync",
    summary: "Encrypted sync: send changes and fetch the next page in one call (body: deviceId, keyId, since, full, limit and push). Returns results, changes, cursor, more and resync. 409 no_keyring or key_changed",
    async handler(c) {
      const req = read(parseSyncV2Request(await c.body()));
      await hourly(c, "calls", SYNC_V2_LIMITS.rate.syncCallsPerHour);
      if (!(await spend(c.sql, `sync2:writes:${c.auth!.tokenId}`, req.push.length, SYNC_V2_LIMITS.rate.writesPerDay, 86_400))) {
        throw limited("That is the most changes that can be sent in a day. The rest will sync tomorrow.");
      }
      const r = await syncRecords(c.sql, c.userId, req);
      return r.ok ? ok(r.response) : fail(409, r.error, MESSAGES[r.error]);
    },
  },
  {
    method: "GET", path: "/sync/v2/manifest", access: "sync",
    summary: "The live records of your cloud copy as collection, id and seq (?after=seq). Send next as after until it is null",
    async handler(c) {
      const raw = c.url.searchParams.get("after") ?? "0";
      if (!/^\d{1,15}$/.test(raw)) throw bad("after is a seq from the server, or 0.");
      await hourly(c, "calls", SYNC_V2_LIMITS.rate.syncCallsPerHour);
      return ok(await getManifest(c.sql, c.userId, Number(raw)));
    },
  },
  {
    method: "GET", path: "/sync/v2/keyring", access: "sync",
    summary: "The sealed keyring of your cloud copy (keyId, version, keyring). 404 when there is none",
    async handler(c) {
      const k = await getKeyring(c.sql, c.userId);
      return k ? ok(k) : fail(404, "not_found", MESSAGES.no_keyring);
    },
  },
  {
    method: "PUT", path: "/sync/v2/keyring", access: "sync",
    summary: "Create or replace the sealed keyring (body: keyring and ifVersion, 0 to create). Returns the version. 409 version_conflict or key_changed. Creating it ends plaintext sync for your account",
    async handler(c) {
      const body = read(parseSyncV2KeyringPut(await c.body()));
      const r = await putKeyring(c.sql, c.userId, body);
      if (r.ok) return ok({ version: r.version });
      return fail(409, r.error, r.error === "key_changed" ? MESSAGES.key_changed : "The keyring changed on another phone. Read it again.");
    },
  },
  {
    method: "POST", path: "/sync/v2/blobs/prepare", access: "sync",
    summary: "Reserve room for encrypted files (body: items of id, class and bytes). Each answers ready, upload (PUT the bytes to url with Content-Type application/octet-stream, then commit), over_quota or too_large",
    async handler(c) {
      const { items } = read(parseSyncV2BlobPrepare(await c.body()));
      await hourly(c, "prepares", SYNC_V2_LIMITS.rate.preparesPerHour);
      try {
        return ok({ items: await prepareBlobs(c.sql, c.storage, { userId: c.userId, tokenId: c.auth!.tokenId, items }) });
      } catch (e) {
        if (e instanceof SyncRateError) throw limited(e.message);
        throw e;
      }
    },
  },
  {
    method: "POST", path: "/sync/v2/blobs/commit", access: "sync",
    summary: "Confirm an uploaded file (body: id). 404 when storage does not hold it at the reserved size",
    async handler(c) {
      const b = await c.body();
      const id = typeof b === "object" && b !== null && !Array.isArray(b) ? (b as { id?: unknown }).id : undefined;
      if (!isSyncOpaqueId(id) || Object.keys(b as object).length !== 1) throw bad("Send { id }.");
      return (await commitBlob(c.sql, c.storage, c.userId, id)) === "ok" ? noContent() : fail(404, "not_found", "That file has not been uploaded.");
    },
  },
  {
    method: "GET", path: "/sync/v2/blobs/{id}", access: "sync",
    summary: "A short-lived download address for one of your encrypted files (url and bytes)",
    async handler(c) {
      const id = c.params.id!;
      if (!isSyncOpaqueId(id)) return fail(404, "not_found", NOT_FOUND);
      const f = await blobDownload(c.sql, c.storage, c.userId, id);
      return f ? ok(f) : fail(404, "not_found", NOT_FOUND);
    },
  },
  {
    method: "GET", path: "/sync/v2/usage", access: "sync",
    summary: "Records per collection and encrypted file bytes against the quota",
    async handler(c) { return ok(await getUsageV2(c.sql, c.userId)); },
  },
  {
    method: "DELETE", path: "/sync/v2", access: "sync",
    summary: "Delete your cloud copy: every record, file and the keyring, and any older plaintext sync data. Your phones keep their own data",
    async handler(c) {
      await eraseSyncV2(c.sql, c.storage, c.userId);
      return noContent();
    },
  },
  {
    method: "POST", path: "/sync/v2/legacy/retire", access: "sync",
    summary: "After moving to encrypted sync, mark the older plaintext data for deletion in 7 days. Returns retiredAt. 409 not_migrated (with missing and filesWaiting) when the encrypted copy does not yet hold it all, or no_keyring",
    async handler(c) {
      const r = await retireLegacy(c.sql, c.userId);
      if (r.ok) return ok({ retiredAt: r.retiredAt });
      if (r.reason === "no_keyring") return fail(409, "no_keyring", MESSAGES.no_keyring);
      return fail(409, "not_migrated", "Not everything has moved to the new cloud copy yet.", { missing: r.missing, filesWaiting: r.filesWaiting });
    },
  },
];
