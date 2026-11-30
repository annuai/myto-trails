// What a rider's move to encrypted sync does to the plaintext (v1) endpoints. Once a rider has a keyring their phones must not
// write plaintext again, and an old app must never be told to delete anything: it just stops syncing and keeps its data.

import type { Sql, TransactionSql } from "postgres";

type Db = Sql | TransactionSql;

/** A plaintext write from a rider who has moved to encrypted sync. */
export class LegacyFrozenError extends Error {
  constructor() {
    super("Update Myto Moto to keep syncing.");
    this.name = "LegacyFrozenError";
  }
}

/** `frozen`: the rider has, or once had, a cloud copy in v2. `retired`: their plaintext data was confirmed moved and is waiting to be purged. */
export async function legacyState(db: Db, userId: string): Promise<{ frozen: boolean; retired: boolean }> {
  const [a] = await db<{ frozen: boolean; retired: boolean }[]>`
    select legacy_frozen_at is not null as frozen, legacy_retired_at is not null as retired
    from sync_account where user_id = ${userId}`;
  return { frozen: a?.frozen ?? false, retired: a?.retired ?? false };
}
