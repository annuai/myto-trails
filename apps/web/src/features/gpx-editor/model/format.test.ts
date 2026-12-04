// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatDistance, formatElevation } from "./format";

describe("formatting", () => {
  it("shows distances in the chosen units, short ones in small units", () => {
    expect([0, 0.5, 0.9996, 48.62, 1234.5].map((k) => formatDistance(k, "metric"))).toEqual(["0 m", "500 m", "1.0 km", "48.6 km", "1,234.5 km"]);
    expect([0.1, 1.609344].map((k) => formatDistance(k, "imperial"))).toEqual(["328 ft", "1.0 mi"]);
  });

  it("shows elevations", () => {
    expect(formatElevation(1234.4, "metric")).toBe("1,234 m");
    expect(formatElevation(1000, "imperial")).toBe("3,281 ft");
    expect(formatElevation(-0.2, "metric")).toBe("0 m");
  });
});
