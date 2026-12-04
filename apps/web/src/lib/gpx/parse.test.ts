// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseGpx } from "./parse";
import { EDITOR_IMPORT_MAX_BYTES, EDITOR_MAX_TAGS } from "./rules";
import { writeGpx } from "./write";

const gpx = (body: string) => `<gpx version="1.1">${body}</gpx>`;
const track = '<trkseg><trkpt lat="11.6" lon="76.1"/></trkseg>';
const nameOf = (xml: string) => {
  const r = parseGpx(xml);
  if (!r.ok) throw new Error(r.error);
  return r.name;
};

describe("parseGpx character references", () => {
  it("decodes them in track names, waypoint names and notes", () => {
    const r = parseGpx(gpx(`<wpt lat="11.6" lon="76.1"><name>Tom&apos;s &quot;tea&quot;</name><desc>&lt;b&gt; &#65;&#x1F600;</desc></wpt><trk><name>A &amp; B</name>${track}</trk>`));
    expect(r.ok && r.name).toBe("A & B");
    expect(r.ok && r.waypoints[0]).toMatchObject({ name: 'Tom\'s "tea"', desc: "<b> A\u{1F600}" });
  });

  it("falls back to the metadata name, decoded", () => {
    expect(nameOf(gpx(`<metadata><name>C &amp; D</name></metadata><trk>${track}</trk>`))).toBe("C & D");
  });

  it("decodes once only, and leaves unknown or impossible references alone", () => {
    expect(nameOf(gpx(`<trk><name>&amp;lt; &#38;amp; &nbsp; &foo; &#0; &#xD800; &#1114112; &#99999999999;</name>${track}</trk>`))).toBe(
      "&lt; &amp; &nbsp; &foo; &#0; &#xD800; &#1114112; &#99999999999;",
    );
  });

  it("keeps CDATA literal", () => {
    expect(nameOf(gpx(`<trk><name><![CDATA[A &amp; <B> & C]]></name>${track}</trk>`))).toBe("A &amp; <B> & C");
    expect(parseGpx(gpx(`<trk><name><![CDATA[open</name>${track}</trk>`))).toHaveProperty("ok");
  });

  it("limits the length after decoding", () => {
    const r = parseGpx(gpx(`<wpt lat="11.6" lon="76.1"><name>${"&amp;".repeat(130)}</name></wpt><trk>${track}</trk>`));
    expect(r.ok && r.waypoints[0]!.name).toBe("&".repeat(120));
  });

  it("does not escape a name twice on a round trip", () => {
    const xml = writeGpx({ name: "A & B", points: [{ lat: 11.6, lon: 76.1 }], waypoints: [] });
    expect(nameOf(xml)).toBe("A & B");
    expect(writeGpx({ name: nameOf(xml)!, points: [{ lat: 11.6, lon: 76.1 }], waypoints: [] })).toBe(xml);
  });
});

describe("parseGpx tag cap", () => {
  const big = gpx(`<trk><trkseg>${'<trkpt lat="11.6" lon="76.1"/>'.repeat(1_000_001)}</trkseg></trk>`);

  it("keeps the server's cap unless a larger one is asked for", () => {
    expect(parseGpx(big)).toEqual({ ok: false, error: "too_complex" });
    const r = parseGpx(big, { maxTags: EDITOR_MAX_TAGS });
    expect(r.ok && r.tracks[0]).toHaveLength(1_000_001);
  }, 60_000);

  it("allows for the editor's biggest file at a typical 20 bytes or more per tag", () => {
    expect(EDITOR_MAX_TAGS).toBeGreaterThanOrEqual(EDITOR_IMPORT_MAX_BYTES / 20);
  });

  it("applies a smaller cap too", () => {
    expect(parseGpx(gpx(`<trk>${track}</trk>`), { maxTags: 3 })).toEqual({ ok: false, error: "too_complex" });
  });
});
