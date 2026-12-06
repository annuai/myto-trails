-- Phone to phone handoff: a place sent from one of a rider's phones to their others, which opens the ride page there.
-- Short-lived on purpose: a row is deleted when the receiving phone confirms it, or after six hours, so no history of
-- destinations is kept. Not end-to-end sealed (a recipient must be reachable by a phone that has no sync key yet); docs/15 says so.

-- The phones that have asked for handoffs lately. A phone registers by asking, so only phones running a build that has this are targets.
create table handoff_device (
  user_id uuid not null references app_user(id) on delete cascade,
  device_id text not null check (char_length(device_id) between 8 and 64),
  label text not null check (char_length(label) between 1 and 40),
  last_seen timestamptz not null default now(),
  primary key (user_id, device_id)
);

-- One row per receiving phone, so "confirmed" is just deleting the phone's own row.
create table handoff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  from_device text not null check (char_length(from_device) between 8 and 64),
  from_label text not null check (char_length(from_label) between 1 and 40),
  to_device text not null check (char_length(to_device) between 8 and 64),
  kind text not null check (kind in ('destination', 'lost', 'shared', 'place')),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index handoff_to_idx on handoff (user_id, to_device, created_at);
create index handoff_expiry_idx on handoff (expires_at);
