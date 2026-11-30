// Undoes synced deletes still inside the 30-day recycle bin. Lists what it would restore; changes nothing without --apply.
// Covers plaintext sync (names shown) and encrypted sync (only collection and opaque id: the server cannot read the record).
// Run: npm run sync:restore -w @moto-trails/web -- --email you@example.com --since 2026-11-20T00:00:00Z [--kind ride|<collection>] [--apply]
// Only deletes made after the server started keeping data have anything to restore (older tombstones are empty and are skipped).
import { createSql } from "../src/server/db/client";
import { restoreDeleted } from "../src/server/sync/v2";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const url = process.env.DATABASE_URL;
const email = arg("email"); const since = arg("since"); const kind = arg("kind");
if (!url || !email || !since || Number.isNaN(Date.parse(since))) {
  console.error("Needs DATABASE_URL, --email and --since <ISO time>");
  process.exit(1);
}
const sql = createSql(url);
try {
  const [u] = await sql`select id from app_user where email = ${email}`;
  if (!u) throw new Error("no such account");
  const where = sql`user_id = ${u.id} and deleted_at >= ${since} and data <> '{}'::jsonb and (${kind ?? null}::text is null or kind = ${kind ?? null})
    and not exists (select 1 from sync_account a where a.user_id = ${u.id} and a.legacy_retired_at is not null)`;
  const rows = await sql`select kind, id, data->>'name' as name, deleted_at, track_key is not null as has_track from sync_record where ${where} order by deleted_at`;
  const apply = process.argv.includes("--apply");
  console.log("Plaintext sync:");
  console.table(rows);
  if (apply && rows.length) {
    // updated_at is moved to now so the restored copy wins over the old delete on every phone.
    const n = await sql`update sync_record set deleted_at = null, updated_at = now(), synced_at = clock_timestamp(), origin_device = 'restore-script' where ${where} returning id`;
    console.log(`restored ${n.length}`);
  }
  const sealed = await restoreDeleted(sql, { userId: u.id as string, since: new Date(since), collection: kind, apply });
  console.log("Encrypted sync:");
  console.table(sealed);
  if (apply) console.log(`restored ${sealed.length}`);
  else console.log(`${rows.length + sealed.length} restorable; add --apply to restore`);
} catch (e) {
  console.error(`failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
