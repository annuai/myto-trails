// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isPublicId, sharedRouteGpx } from "./shared-routes";

describe("shared route ids and GPX", () => {
  it("takes only ten-character link ids", () => {
    expect(isPublicId("abcdefghjk")).toBe(true);
    expect(isPublicId("short")).toBe(false);
    expect(isPublicId("ABCDEFGHJK")).toBe(false);
  });

  it("writes GPX with the route and waypoints, escaping text", () => {
    const points = Array.from({ length: 5 }, (_, i): [number, number] => [12 + i * 0.0001, 77 + i * 0.0001]);
    const xml = sharedRouteGpx({ name: "A & B <loop>", points, waypoints: [{ name: "Fuel", lat: 12.5, lng: 77.5 }], distanceKm: 37, elevationGainM: null }, "https://x.test/route/abc");
    expect(xml).toContain("A &amp; B &lt;loop&gt;");
    expect(xml).toContain('<wpt lat="12.5" lon="77.5">');
    expect(xml.match(/<trkpt /g)).toHaveLength(5);
  });
});
