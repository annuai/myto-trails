-- Encrypted sync, v2 (docs/sync-design.md). Additive: the v1 tables of 0050 stay, so phones that have not moved keep syncing.
-- The server cannot read a record: `enc` and the keyring are text sealed on the phone. It sees collection names, opaque ids,
-- versions, sizes, times and device ids.

-- One row per rider who has used v2. Every writer locks it first, so `seq` order is commit order and a pull cannot miss a
-- slower transaction. `seq` and `purged_seq` survive an erase: an old cursor must never skip records of the next cloud copy.
create table sync_account (
  user_id uuid primary key references app_user(id) on delete cascade,
  seq bigint not null default 0 check (seq >= 0),
  key_id text check (key_id ~ '^[0-9a-f]{32}$'),
  -- `json`, not `jsonb`: stored as sent, so its size is the size the API limited (jsonb rewrites numbers and can grow).
  keyring json check (octet_length(keyring::text) <= 12288),
  keyring_version integer not null default 0 check (keyring_version >= 0),
  -- The highest seq of any purged tombstone: a phone whose cursor is below it has missed deletes and must resync.
  purged_seq bigint not null default 0 check (purged_seq >= 0),
  -- When the rider first had a keyring: plaintext (v1) writes are refused from then on. An erase does not clear it, or a phone still
  -- on an older app would start writing plaintext again after the rider deleted their cloud copy.
  legacy_frozen_at timestamptz,
  -- When the rider's plaintext (v1) data was confirmed moved. The purge deletes it a week later.
  legacy_retired_at timestamptz,
  check ((key_id is null) = (keyring is null))
);

-- A deleted record keeps its `enc` and files for 30 days, so the delete can be undone (scripts/sync-restore.mts).
create table sync_item (
  user_id uuid not null references app_user(id) on delete cascade,
  collection text not null check (collection ~ '^[a-z][a-z0-9_]{1,31}$'),
  id text not null check (id ~ '^[A-Z0-9]{26}$'),
  seq bigint not null check (seq >= 1),
  v smallint not null check (v >= 1),
  enc text check (octet_length(enc) <= 49152),
  blob_refs text[] not null default '{}' check (cardinality(blob_refs) <= 8),
  origin_device text not null check (char_length(origin_device) between 8 and 64),
  deleted_at timestamptz,
  primary key (user_id, collection, id),
  check (deleted_at is not null or enc is not null)
);
create unique index sync_item_seq_idx on sync_item (user_id, seq);
create index sync_item_tombstone_idx on sync_item (deleted_at) where deleted_at is not null;
create index sync_item_files_idx on sync_item (user_id) where blob_refs <> '{}';

-- Encrypted files. `blob_id` is chosen by the phone (a keyed hash); `object_key` is chosen here and random, so one rider can
-- never name another's object and a removed file's key is never reused.
create table sync_blob (
  user_id uuid not null references app_user(id) on delete cascade,
  blob_id text not null check (blob_id ~ '^[A-Z0-9]{26}$'),
  class text not null check (class in ('track', 'media')),
  bytes integer not null check (bytes between 1 and 8396800),
  state text not null default 'pending' check (state in ('pending', 'ready')),
  object_key text not null unique check (char_length(object_key) <= 200),
  created_at timestamptz not null default now(),
  committed_at timestamptz,
  primary key (user_id, blob_id)
);
create index sync_blob_age_idx on sync_blob (created_at);

-- Stored objects to remove. No link to a rider, so it outlives an account. A signed upload address stays usable after the row
-- that owned it is gone, so removal is repeated after it has expired, and retried until it succeeds.
create table sync_trash (
  object_key text primary key check (char_length(object_key) <= 200),
  remove_after timestamptz not null
);
create index sync_trash_due_idx on sync_trash (remove_after);

-- Row level security stays "no policies": only the API, which filters by user_id, reads these.
alter table sync_account enable row level security;
alter table sync_item enable row level security;
alter table sync_blob enable row level security;
alter table sync_trash enable row level security;
revoke all on sync_account, sync_item, sync_blob, sync_trash from anon, authenticated;
