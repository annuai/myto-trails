// The v2 server in memory, one rider's account, for tests of the phone's engine. It is the reference for how the real server
// (apps/web/src/server/sync) behaves. Not covered: auth, rate limits, signed URLs and the legacy (v1) endpoints.
// Imported from "@moto-trails/domain/sync-memory-server", so it never ships in an app.

import { SYNC_V2_LIMITS, type SyncBlobClass } from "./limits";
import type { SyncCollection } from "./registry";
import {
  decideV2, parseSyncV2BlobPrepare, parseSyncV2KeyringPut, parseSyncV2Request,
  type SyncV2BlobPrepareResponse, type SyncV2BlobPrepared, type SyncV2ErrorCode, type SyncV2Item, type SyncV2KeyringRecord, type SyncV2Manifest, type SyncV2PushResult, type SyncV2Response, type SyncV2Usage,
} from "./v2";

/** A record as stored. A tombstone keeps the text and files it had, so the delete can be undone. */
export type MemorySyncRow = { c: SyncCollection; id: string; seq: number; v: number; device: string; enc: string | null; blobs: string[]; deleted: boolean; deletedAt: number | null };
type Blob = { class: SyncBlobClass; bytes: number; createdAt: number; ready: boolean; data: Uint8Array | null };

export type MemorySyncResult = { ok: true; response: SyncV2Response } | { ok: false; error: SyncV2ErrorCode; message: string };
export type MemorySyncKeyringResult = { ok: true; version: number } | { ok: false; error: "invalid_request" | "version_conflict" | "key_changed" };

const HOUR = 3_600_000;

export type MemorySyncServer = ReturnType<typeof createMemorySyncServer>;

/** `now` is the server's clock in ms, for the purge. Bodies are what the HTTP endpoints take, so the real parsing and limits apply. */
export function createMemorySyncServer(opts: { now?: () => number } = {}) {
  const now = opts.now ?? Date.now;
  let seq = 0, purgedSeq = 0;
  let keyring: SyncV2KeyringRecord | null = null;
  const rows = new Map<string, MemorySyncRow>();
  const blobs = new Map<string, Blob>();
  // Everything in and out is copied, as it would be over the network.
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const bySeq = () => [...rows.values()].sort((a, b) => a.seq - b.seq);
  const wire = (r: MemorySyncRow): SyncV2Item => {
    const head = { c: r.c, id: r.id, seq: r.seq, v: r.v, device: r.device };
    return r.deleted ? { ...head, deleted: true } : { ...head, deleted: false, enc: r.enc!, blobs: [...r.blobs] };
  };
  const used = (cls: SyncBlobClass, except?: string) => [...blobs].reduce((n, [id, b]) => (b.class === cls && id !== except ? n + b.bytes : n), 0);

  return {
    /** `GET /sync/v2/keyring`; null is the 404. */
    getKeyring: (): SyncV2KeyringRecord | null => keyring && copy(keyring),

    /** `PUT /sync/v2/keyring`. */
    putKeyring(body: unknown): MemorySyncKeyringResult {
      const p = parseSyncV2KeyringPut(body);
      if (!p.ok) return { ok: false, error: "invalid_request" };
      if (keyring && keyring.keyId !== p.value.keyId) return { ok: false, error: "key_changed" };
      if (p.value.ifVersion !== (keyring?.version ?? 0)) return { ok: false, error: "version_conflict" };
      keyring = copy({ keyId: p.value.keyId, keyring: p.value.keyring, version: p.value.ifVersion + 1 });
      return { ok: true, version: keyring.version };
    },

    /** `POST /sync/v2`. */
    sync(body: unknown): MemorySyncResult {
      const p = parseSyncV2Request(body);
      if (!p.ok) return { ok: false, error: "invalid_request", message: p.error };
      const req = p.value;
      if (!keyring) return { ok: false, error: "no_keyring", message: "There is no cloud copy." };
      if (keyring.keyId !== req.keyId) return { ok: false, error: "key_changed", message: "The cloud copy has a different key." };
      // Checked before the push: a phone that missed purged deletes would otherwise write against records it does not know are gone.
      if (!req.full && req.since < purgedSeq) return { ok: true, response: { results: [], changes: [], cursor: req.since, more: false, resync: true } };

      const results = req.push.map((change): SyncV2PushResult => {
        const key = `${change.c}:${change.id}`, ref = { c: change.c, id: change.id };
        const stored = rows.get(key) ?? null;
        const liveCount = [...rows.values()].filter((r) => r.c === change.c && !r.deleted).length;
        const d = decideV2(stored, change, { liveCount });
        if (d === "conflict") return { ...ref, status: d, current: wire(stored!) };
        if (d === "upgrade") return { ...ref, status: d, currentV: stored!.v };
        if (d !== "accept") return { ...ref, status: d };
        rows.set(key, {
          ...ref, seq: ++seq, v: change.v, device: req.deviceId, deleted: change.deleted, deletedAt: change.deleted ? now() : null,
          enc: change.deleted ? (stored?.enc ?? null) : change.enc, blobs: change.deleted ? (stored?.blobs ?? []) : [...change.blobs],
        });
        return { ...ref, status: "accepted", seq };
      });

      const waiting = bySeq().filter((r) => r.seq > req.since && (req.full || r.device !== req.deviceId));
      const page: MemorySyncRow[] = [];
      let chars = 0;
      for (const r of waiting) {
        const size = r.deleted ? 0 : r.enc!.length;
        if (page.length >= req.limit || (page.length > 0 && chars + size > SYNC_V2_LIMITS.maxPullChars)) break;
        page.push(r); chars += size;
      }
      const more = page.length < waiting.length;
      // With nothing left, the cursor goes to the latest seq: nothing can commit below it while the account is locked.
      return { ok: true, response: copy({ results, changes: page.map(wire), cursor: more ? page.at(-1)!.seq : seq, more, resync: false }) };
    },

    /** `GET /sync/v2/manifest?after=`. */
    manifest(after = 0, limit: number = SYNC_V2_LIMITS.manifestPage): SyncV2Manifest {
      const live = bySeq().filter((r) => !r.deleted && r.seq > after);
      const items = live.slice(0, limit).map((r) => ({ c: r.c, id: r.id, seq: r.seq }));
      return { items, next: live.length > limit ? items.at(-1)!.seq : null };
    },

    /** `POST /sync/v2/blobs/prepare`. */
    prepareBlobs(body: unknown): ({ ok: true } & SyncV2BlobPrepareResponse) | { ok: false; error: "invalid_request" } {
      const p = parseSyncV2BlobPrepare(body);
      if (!p.ok) return { ok: false, error: "invalid_request" };
      const items = p.value.items.map((f): SyncV2BlobPrepared => {
        if (blobs.get(f.id)?.ready) return { id: f.id, status: "ready" };
        if (f.bytes > SYNC_V2_LIMITS.maxBlobBytes) return { id: f.id, status: "too_large" };
        if (used(f.class, f.id) + f.bytes > SYNC_V2_LIMITS.blobQuotaBytes[f.class]) return { id: f.id, status: "over_quota" };
        blobs.set(f.id, { class: f.class, bytes: f.bytes, createdAt: now(), ready: false, data: null });
        return { id: f.id, status: "upload", url: `memory:${f.id}` };
      });
      return { ok: true, items };
    },

    /** The PUT to the signed URL, which only takes the size that was signed. */
    uploadBlob(id: string, data: Uint8Array): "ok" | "missing" | "size_mismatch" {
      const b = blobs.get(id);
      if (!b) return "missing";
      if (data.byteLength !== b.bytes) return "size_mismatch";
      b.data = data.slice();
      return "ok";
    },

    /** `POST /sync/v2/blobs/commit`. */
    commitBlob(id: string): "ok" | "missing" {
      const b = blobs.get(id);
      if (!b?.data) return "missing";
      b.ready = true;
      return "ok";
    },

    /** `GET /sync/v2/blobs/{id}` and the download; null is the 404. */
    getBlob(id: string): Uint8Array | null {
      const b = blobs.get(id);
      return b?.ready ? b.data!.slice() : null;
    },

    /** `GET /sync/v2/usage`. */
    usage(): SyncV2Usage {
      const counts: SyncV2Usage["counts"] = {};
      for (const r of rows.values()) if (!r.deleted) counts[r.c] = (counts[r.c] ?? 0) + 1;
      return { counts, bytes: { track: used("track"), media: used("media") }, maxBytes: { ...SYNC_V2_LIMITS.blobQuotaBytes } };
    },

    /** `DELETE /sync/v2`. `seq` keeps counting, so an old cursor never skips records of the next copy. */
    erase(): void { rows.clear(); blobs.clear(); keyring = null; },

    /** The nightly purge. */
    purge(): void {
      const t = now();
      for (const [key, r] of rows) {
        if (!r.deleted || r.deletedAt! >= t - SYNC_V2_LIMITS.tombstoneDays * 24 * HOUR) continue;
        purgedSeq = Math.max(purgedSeq, r.seq);
        rows.delete(key);
      }
      const referenced = new Set([...rows.values()].flatMap((r) => r.blobs));
      for (const [id, b] of blobs) if (b.createdAt < t - SYNC_V2_LIMITS.orphanBlobHours * HOUR && (!b.ready || !referenced.has(id))) blobs.delete(id);
    },

    /** Every stored record, tombstones included, for assertions. */
    items: (): MemorySyncRow[] => copy(bySeq()),
  };
}
