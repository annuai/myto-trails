import { describe, expect, it } from "vitest";
import { parseAck, parseSend } from "./handoff";

const good = { deviceId: "phone-aaaa-1111", label: "iPhone", kind: "destination", lat: 12.97, lng: 77.59, name: "Nandi Hills" };

describe("parseSend", () => {
  it("accepts a place with its phone", () => { expect(parseSend(good)).toEqual({ ok: true, value: good }); });
  it("trims the name", () => { expect(parseSend({ ...good, name: "  Nandi Hills " })).toMatchObject({ ok: true, value: { name: "Nandi Hills" } }); });
  it.each([
    ["not an object", "x"], ["short device id", { ...good, deviceId: "abc" }], ["no label", { ...good, label: "" }], ["unknown kind", { ...good, kind: "other" }],
    ["no name", { ...good, name: " " }], ["latitude off the globe", { ...good, lat: 91 }], ["longitude as text", { ...good, lng: "77" }], ["NaN", { ...good, lat: NaN }],
  ])("refuses %s", (_, body) => { expect(parseSend(body).ok).toBe(false); });
});

describe("parseAck", () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  it("takes ids of handoffs", () => { expect(parseAck({ deviceId: good.deviceId, label: "iPhone", ids: [id] })).toMatchObject({ ok: true, value: { ids: [id] } }); });
  it("refuses empty lists, too many, and anything that is not an id", () => {
    for (const ids of [[], Array(21).fill(id), ["1; drop table"], [5]]) expect(parseAck({ deviceId: good.deviceId, label: "iPhone", ids }).ok).toBe(false);
  });
});
