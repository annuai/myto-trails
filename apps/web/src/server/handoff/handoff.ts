// Phone to phone handoff: the queries and the checks on what a phone sends. Every query is filtered by `user_id`.
// Rows are short-lived: deleted when the receiving phone confirms, or after TTL. See docs/15-myto-app-architecture.md.

import type { Sql } from "postgres";

export const HANDOFF = {
  /** How long a handoff waits for a phone to pick it up. */
  ttlMs: 6 * 3_600_000,
  /** The most a phone may have waiting; more are not queued for it, so one forgotten phone cannot fill the table. */
  maxPending: 20,
  /** A phone not heard from in this long is no longer a target, nor counted as another phone (a signed-out or sold phone stops being one). */
  deviceMaxAgeMs: 14 * 86_400_000,
  maxName: 120,
  maxLabel: 40,
} as const;

export const HANDOFF_KINDS = ["destination", "lost", "shared", "place"] as const;
export type HandoffKind = (typeof HANDOFF_KINDS)[number];

export type HandoffDevice = { deviceId: string; label: string };
export type HandoffSend = HandoffDevice & { kind: HandoffKind; lat: number; lng: number; name: string };
export type HandoffItem = { id: string; kind: HandoffKind; lat: number; lng: number; name: string; fromLabel: string; createdAt: string };

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.trim().length >= 1 && v.trim().length <= max ? v.trim() : undefined);
/** A phone's own random id: letters, digits and dashes, 8 to 64 long (the sync device id has this shape). */
export const deviceIdOf = (v: unknown): string | undefined => (typeof v === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : undefined);

export function parseDevice(v: { deviceId?: unknown; label?: unknown }): Parsed<HandoffDevice> {
  const deviceId = deviceIdOf(v.deviceId);
  const label = text(v.label, HANDOFF.maxLabel);
  if (!deviceId) return { ok: false, error: "deviceId must be 8 to 64 letters, digits, - or _." };
  if (!label) return { ok: false, error: `label must be 1 to ${HANDOFF.maxLabel} characters.` };
  return { ok: true, value: { deviceId, label } };
}

export function parseSend(body: unknown): Parsed<HandoffSend> {
  if (!isObject(body)) return { ok: false, error: "Send a JSON object." };
  const d = parseDevice(body);
  if (!d.ok) return d;
  const kind = HANDOFF_KINDS.find((k) => k === body.kind);
  const name = text(body.name, HANDOFF.maxName);
  const { lat, lng } = body;
  if (!kind) return { ok: false, error: `kind is one of ${HANDOFF_KINDS.join(", ")}.` };
  if (!name) return { ok: false, error: `name must be 1 to ${HANDOFF.maxName} characters.` };
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { ok: false, error: "lat and lng must be real coordinates." };
  }
  return { ok: true, value: { ...d.value, kind, lat, lng, name } };
}

export function parseAck(body: unknown): Parsed<HandoffDevice & { ids: string[] }> {
  if (!isObject(body)) return { ok: false, error: "Send a JSON object." };
  const d = parseDevice(body);
  if (!d.ok) return d;
  const ids = body.ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > HANDOFF.maxPending || !ids.every((i) => typeof i === "string" && /^[0-9a-f-]{36}$/.test(i))) {
    return { ok: false, error: `ids is 1 to ${HANDOFF.maxPending} handoff ids.` };
  }
  return { ok: true, value: { ...d.value, ids: ids as string[] } };
}

/** Longest a phone's "last seen" may go without a refresh. Asking every 20 s must not write every 20 s (a write per poll per phone fills the free database's write budget for nothing). */
const SEEN_REFRESH_MS = 10 * 60_000;

/** Notes that a phone is here, so others can send to it. Writes only when it is new, renamed, or not noted for SEEN_REFRESH_MS. */
async function seen(sql: Sql, userId: string, d: HandoffDevice, now: Date): Promise<void> {
  const stale = new Date(now.getTime() - SEEN_REFRESH_MS);
  await sql`
    insert into handoff_device (user_id, device_id, label, last_seen) values (${userId}, ${d.deviceId}, ${d.label}, ${now})
    on conflict (user_id, device_id) do update set label = excluded.label, last_seen = excluded.last_seen
    where handoff_device.last_seen < ${stale} or handoff_device.label <> excluded.label`;
}

/** Queues the place for each of the rider's other recently seen phones (one that already has the most waiting is skipped). Returns how many phones it was queued for. */
export async function sendHandoff(sql: Sql, userId: string, s: HandoffSend, now: Date): Promise<number> {
  await seen(sql, userId, s, now);
  await sql`delete from handoff where user_id = ${userId} and expires_at < ${now}`;
  const expires = new Date(now.getTime() + HANDOFF.ttlMs);
  const since = new Date(now.getTime() - HANDOFF.deviceMaxAgeMs);
  const rows = await sql`
    insert into handoff (user_id, from_device, from_label, to_device, kind, lat, lng, name, created_at, expires_at)
    select ${userId}, ${s.deviceId}, ${s.label}, d.device_id, ${s.kind}, ${s.lat}, ${s.lng}, ${s.name}, ${now}, ${expires}
    from handoff_device d
    where d.user_id = ${userId} and d.device_id <> ${s.deviceId} and d.last_seen > ${since}
      and (select count(*) from handoff h where h.user_id = d.user_id and h.to_device = d.device_id and h.expires_at > ${now}) < ${HANDOFF.maxPending}
    returning id`;
  return rows.length;
}

/** What is waiting for this phone, oldest first. Asking also registers the phone. Nothing is removed until the phone confirms. */
export async function waitingHandoffs(sql: Sql, userId: string, d: HandoffDevice, now: Date): Promise<HandoffItem[]> {
  await seen(sql, userId, d, now);
  const rows = await sql<{ id: string; kind: HandoffKind; lat: number; lng: number; name: string; from_label: string; created_at: Date }[]>`
    select id, kind, lat, lng, name, from_label, created_at from handoff
    where user_id = ${userId} and to_device = ${d.deviceId} and from_device <> ${d.deviceId} and expires_at > ${now}
    order by created_at limit ${HANDOFF.maxPending}`;
  return rows.map((r) => ({ id: r.id, kind: r.kind, lat: r.lat, lng: r.lng, name: r.name, fromLabel: r.from_label, createdAt: new Date(r.created_at).toISOString() }));
}

/** The phone has shown these; drops them. Only this phone's own rows can be dropped. */
export async function confirmHandoffs(sql: Sql, userId: string, d: HandoffDevice, ids: string[]): Promise<void> {
  await sql`delete from handoff where user_id = ${userId} and to_device = ${d.deviceId} and id = any(${ids}::uuid[])`;
}

/** How many of the rider's other phones have been seen lately: the app shows "Send to other phone" only when there is one. */
export async function otherPhones(sql: Sql, userId: string, deviceId: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - HANDOFF.deviceMaxAgeMs);
  const [row] = await sql<{ n: number }[]>`select count(*)::int as n from handoff_device where user_id = ${userId} and device_id <> ${deviceId} and last_seen > ${since}`;
  return row?.n ?? 0;
}
