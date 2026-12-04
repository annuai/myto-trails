// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ingestGpx } from "../../server/gpx/ingest";
import { line, makeGpx } from "./fixtures";
import { parseGpx } from "./parse";
import { writeGpx } from "./write";

const pts = [{ lat: 11.6, lon: 76.1, ele: 100 }, { lat: 11.601, lon: 76.1 }];

describe("writeGpx time and notes", () => {
  it("writes the same bytes as before when there is no time or note", () => {
    expect(writeGpx({ name: "Ridge", points: pts, waypoints: [{ lat: 11.6, lon: 76.1, name: "Gate" }] })).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Moto Trails" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>Ridge</name></metadata><wpt lat="11.6" lon="76.1"><name>Gate</name></wpt><trk><name>Ridge</name><trkseg><trkpt lat="11.6" lon="76.1"><ele>100</ele></trkpt><trkpt lat="11.601" lon="76.1"></trkpt></trkseg></trk></gpx>\n',
    );
  });

  it("round trips times and waypoint notes", () => {
    const time = Date.parse("2026-01-01T00:00:00Z");
    const xml = writeGpx({ name: "T", points: [{ ...pts[0]!, time }, { ...pts[1]!, time: NaN }], waypoints: [{ lat: 11.6, lon: 76.1, name: "Gate", desc: "Locked <after> 6" }] });
    expect(xml).toContain("<ele>100</ele><time>2026-01-01T00:00:00.000Z</time>");
    expect(xml.match(/<time>/g)).toHaveLength(1);
    expect(xml).toContain("<desc>Locked &lt;after&gt; 6</desc>");
    const r = parseGpx(xml);
    expect(r.ok && r.tracks[0]![0]!.time).toBe(time);
  });

  it("reads a waypoint note of at most 500 characters", () => {
    const r = parseGpx(makeGpx(line(2), `<wpt lat="11.6" lon="76.1"><name>Gate</name><desc>${"x".repeat(600)}</desc></wpt>`));
    expect(r.ok && r.waypoints[0]!.desc).toHaveLength(500);
  });

  it("keeps notes and times out of what the server stores", () => {
    const xml = makeGpx(line(100, undefined, { time: (i) => Date.parse("2026-01-01T00:00:00Z") + i * 10_000 }), '<wpt lat="11.6" lon="76.1"><name>Gate</name><desc>My house</desc></wpt>');
    const r = ingestGpx(new TextEncoder().encode(xml));
    expect(r.ok && r.waypoints).toEqual([{ lat: 11.6, lon: 76.1, name: "Gate" }]);
    expect(r.ok && r.cleanGpx).not.toMatch(/<time>|<desc>|My house/);
  });
});
