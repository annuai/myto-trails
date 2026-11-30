// Limits of encrypted sync (v2), applied by the server and respected by the phone. Per-collection limits are in registry.ts.
// The free tiers are the reason for most of them: R2 gives 10 GB, a Vercel function takes 4.5 MB.

const KB = 1024, MB = 1024 * 1024;

/** The two quotas files count toward. `track`: ride tracks and imported trip lines, always synced. `media`: photos, voice notes and document images, only when the rider switches them on. */
export type SyncBlobClass = "track" | "media";
export const SYNC_BLOB_CLASSES: readonly SyncBlobClass[] = ["track", "media"];

export const SYNC_V2_LIMITS = {
  /**
   * Changes in one push. Each can be answered with a conflict carrying a whole stored record (48 KB), beside a 1 MB pull page, and a
   * Vercel function may answer with 4.5 MB: past that a push of small changes to large records would fail the same way for ever.
   */
  maxChanges: 50,
  /** One record's `enc` (base64 characters). With its envelope it must fit the 64 KB body cap on its own. */
  maxEncChars: 48 * KB,
  defaultPull: 100,
  maxPull: 200,
  /** A pull page stops before its `enc` text passes this (it always holds at least one item), so a page of big records stays under the response cap. */
  maxPullChars: 1_000_000,
  manifestPage: 1000,
  /** File ids one record may name (the database check). */
  maxBlobRefs: 8,
  maxKeyringBytes: 4 * KB,
  /** One stored (encrypted) file: the phone's largest file is 8 MB, and encryption adds 40 bytes per 64 KB. */
  maxBlobBytes: 8 * MB + 8 * KB,
  /** Per rider and class, pending and ready files together. */
  blobQuotaBytes: { track: 50 * MB, media: 100 * MB } satisfies Record<SyncBlobClass, number>,
  /** Files in one prepare call. */
  maxPrepare: 50,
  tombstoneDays: 30,
  /** An unreferenced or never-committed file older than this is removed. */
  orphanBlobHours: 24,
  /** How long plaintext (v1) data is kept after a rider's move to v2, before the purge removes it. */
  legacyGraceDays: 7,
  /** Rate limits, per app token. */
  rate: { syncCallsPerHour: 120, preparesPerHour: 300, writesPerDay: 5000, newMediaBytesPerDay: 200 * MB },
} as const;

/** What a rider has paid for, as far as sync cares. */
export type SyncEntitlement = { kind: string; status: string };
/** Whether photos, voice notes and document images may sync. Everyone for now; the one place a paid plan would gate it. */
export const canSyncMedia = (_entitlements: readonly SyncEntitlement[] = []): boolean => true;
