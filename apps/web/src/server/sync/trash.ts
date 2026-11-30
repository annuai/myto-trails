// The durable list of stored sync files to remove (table `sync_trash`). A key is written in the same transaction that drops its
// row, so a removal that fails, or a late upload through a still-valid address, is caught by the nightly purge.

import type { Sql, TransactionSql } from "postgres";
import type { StorageProvider } from "../storage";

type Db = Sql | TransactionSql;

/** Longer than a signed upload address lives (UPLOAD_URL_SECONDS in v2.ts). */
export const UPLOAD_GRACE_MS = 60 * 60 * 1000;
/** Most objects removed in one purge run; the rest wait for the next night. */
export const TRASH_BATCH = 500;
const PARALLEL = 20;

/** Records keys to remove at or after `removeAfter`. Call inside the transaction that stops referring to them. */
export async function trashObjects(db: Db, keys: string[], removeAfter: Date): Promise<void> {
  if (keys.length === 0) return;
  await db`
    insert into sync_trash (object_key, remove_after) select k, ${removeAfter} from unnest(${keys}::text[]) as k
    on conflict (object_key) do update set remove_after = greatest(sync_trash.remove_after, excluded.remove_after)`;
}

/** Tries to remove files at once, after the commit. A failure is left to the purge. */
export async function removeNow(storage: StorageProvider, keys: string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += PARALLEL) {
    await Promise.allSettled(keys.slice(i, i + PARALLEL).map((k) => storage.remove("originals", k)));
  }
}

/** Removes the files that are due and forgets the ones that went. */
export async function emptyTrash(db: Db, storage: StorageProvider, now: Date): Promise<{ removed: number; failed: number }> {
  const due = await db<{ object_key: string }[]>`select object_key from sync_trash where remove_after <= ${now} order by remove_after limit ${TRASH_BATCH}`;
  const gone: string[] = [];
  for (let i = 0; i < due.length; i += PARALLEL) {
    await Promise.all(due.slice(i, i + PARALLEL).map(async ({ object_key }) => {
      try {
        await storage.remove("originals", object_key);
        gone.push(object_key);
      } catch { /* stays listed for the next run */ }
    }));
  }
  if (gone.length) await db`delete from sync_trash where object_key = any(${gone}::text[]) and remove_after <= ${now}`;
  return { removed: gone.length, failed: due.length - gone.length };
}
