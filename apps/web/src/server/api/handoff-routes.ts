// API routes of phone to phone handoff: send a place to the rider's other phones, ask what is waiting, confirm it was shown.
// Reuses the `sync` scope the app's token already has, so phones already signed in need no new token.

import { confirmHandoffs, otherPhones, parseAck, parseDevice, parseSend, sendHandoff, waitingHandoffs } from "../handoff/handoff";
import { ApiError, ok, type Ctx, type RouteDef } from "./http";

const bad = (m: string) => new ApiError(400, "invalid_request", m);

/** Counts one call against a per-token hourly limit. A phone asking every 20 seconds in the foreground is 180 an hour. */
async function hourly(c: Ctx, name: string, limit: number): Promise<void> {
  const [hit] = await c.sql`select rate_limit_hit(${`handoff:${name}:${c.auth!.tokenId}`}, ${limit}, 3600) as ok`;
  if (!hit!.ok) throw new ApiError(429, "rate_limited", "Too many handoffs. Try again in a little while.");
}

export const handoffRoutes: RouteDef[] = [
  {
    method: "POST", path: "/handoff", access: "sync",
    summary: "Send a place to your other phones (body: deviceId, label, kind destination|lost|shared|place, lat, lng, name). Returns sent: how many phones it was queued for",
    async handler(c) {
      const r = parseSend(await c.body());
      if (!r.ok) throw bad(r.error);
      await hourly(c, "send", 60);
      return ok({ sent: await sendHandoff(c.sql, c.userId, r.value, c.now) });
    },
  },
  {
    method: "GET", path: "/handoff", access: "sync",
    summary: "What is waiting for this phone (?deviceId=&label=), and how many other phones of yours were seen lately (others). Asking registers the phone. Nothing is removed until it is confirmed",
    async handler(c) {
      const r = parseDevice({ deviceId: c.url.searchParams.get("deviceId"), label: c.url.searchParams.get("label") });
      if (!r.ok) throw bad(r.error);
      await hourly(c, "poll", 600);
      const items = await waitingHandoffs(c.sql, c.userId, r.value, c.now);
      return ok({ items, others: await otherPhones(c.sql, c.userId, r.value.deviceId, c.now) });
    },
  },
  {
    method: "POST", path: "/handoff/confirm", access: "sync",
    summary: "This phone has shown these handoffs (body: deviceId, label, ids); they are dropped",
    async handler(c) {
      const r = parseAck(await c.body());
      if (!r.ok) throw bad(r.error);
      await hourly(c, "confirm", 300);
      await confirmHandoffs(c.sql, c.userId, r.value, r.value.ids);
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    },
  },
];
