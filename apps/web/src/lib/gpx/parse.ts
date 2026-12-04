// Reads GPX text into tracks and waypoints. Declarations (DOCTYPE, ENTITY) are refused outright, for safety. Browser safe.

import { XMLParser } from "fast-xml-parser";

/** A point on a track, with optional elevation and time. */
export type TrackPoint = { lat: number; lon: number; ele?: number; time?: number };
/** A named point, with an optional note. */
export type Waypoint = { lat: number; lon: number; name: string; desc?: string };

/** Why GPX text could not be read. */
export type ParseError = "doctype_not_allowed" | "not_gpx" | "no_track_points" | "invalid_coordinates" | "too_complex";
/** What to tell the rider for each way a GPX can fail to parse. */
export const PARSE_MESSAGES: Record<ParseError, string> = {
  doctype_not_allowed: "This file contains declarations that are not allowed in a GPX file, so it was refused for safety.",
  not_gpx: "This does not look like a GPX file.",
  no_track_points: "No track points were found. Export the recorded track (not just waypoints or a planned route).",
  invalid_coordinates: "The track has positions that are not on Earth, so the GPS data looks corrupt.",
  too_complex: "This file is too large or too deeply nested to process.",
};
/** The tracks and waypoints, or why not. */
export type ParseResult =
  | { ok: true; tracks: TrackPoint[][]; waypoints: Waypoint[]; name?: string }
  | { ok: false; error: ParseError };

/** The default tag cap, sized for the server's upload limit; the editor passes a larger one for bigger files. */
const MAX_TAGS = 1_000_000;
const MAX_DEPTH = 100;

// Untrusted XML: DOCTYPE and ENTITY declarations are refused outright (no XXE, no entity bombs), the parser never expands
// entities (`decode` below handles only the built-in ones), and nesting and tag counts are bounded before the parser runs.
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  processEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ["trk", "trkseg", "trkpt", "wpt", "rte", "rtept"].includes(name),
});

function tooComplex(xml: string, maxTags: number): boolean {
  let tags = 0;
  for (let i = xml.indexOf("<"); i !== -1; i = xml.indexOf("<", i + 1)) if (++tags > maxTags) return true;
  let depth = 0;
  for (const m of xml.matchAll(/<(\/?)([A-Za-z_][^\s>/]*)[^>]*?(\/?)>/g)) {
    if (m[1]) depth--;
    else if (!m[3]) depth++;
    if (depth > MAX_DEPTH) return true;
  }
  return false;
}

const num = (v: unknown): number | undefined => {
  if (typeof v !== "string" || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

const PREDEFINED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

// Safe although the parser keeps processEntities off: declarations were refused, so no custom entity exists; this is one pass
// whose output is never scanned again and is never longer than its input (no expansion bomb); and it runs after parsing, so a
// decoded "<" cannot become markup. Without it "A &amp; B" stayed literal and was escaped a second time on write.
const decode = (s: string) =>
  s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-fA-F]+));/g, (ref, named?: string, dec?: string, hex?: string) => {
    if (named) return PREDEFINED[named]!;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    // Zero, surrogates and numbers past Unicode stay as written (fromCodePoint throws on the last).
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ref;
  });

/** CDATA is literal text but the parser merges it with the rest, so its ampersands are escaped first for `decode` to undo. */
function protectCdata(xml: string): string {
  let out = "";
  let done = 0;
  // indexOf, not a regex: many unclosed openings would make a lazy match quadratic.
  for (let open = xml.indexOf("<![CDATA["); open !== -1; open = xml.indexOf("<![CDATA[", done)) {
    const close = xml.indexOf("]]>", open + 9);
    if (close === -1) break;
    out += xml.slice(done, open) + xml.slice(open, close).replace(/&/g, "&amp;");
    done = close;
  }
  return out + xml.slice(done);
}

type Node = Record<string, unknown>;
const asNode = (v: unknown): Node | undefined => (v && typeof v === "object" ? (v as Node) : undefined);
const text = (v: unknown): string | undefined => (typeof v === "string" ? v : asNode(v)?.["#text"] != null ? String(asNode(v)!["#text"]) : undefined);

/** Human text (a name or note), with its character references decoded. */
const label = (v: unknown): string | undefined => {
  const raw = text(v);
  return raw === undefined ? undefined : decode(raw);
};

function point(node: unknown): TrackPoint | null {
  const n = asNode(node);
  if (!n) return null;
  const lat = num(n["@_lat"]);
  const lon = num(n["@_lon"]);
  if (lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const time = text(n.time) ? Date.parse(text(n.time)!) : NaN;
  return { lat, lon, ele: num(text(n.ele)), time: Number.isFinite(time) ? time : undefined };
}

/** A point with a latitude or longitude that exists as a number but is not on Earth: corrupt data, not an empty file. */
function offEarth(node: unknown): boolean {
  const n = asNode(node);
  if (!n) return false;
  const lat = num(n["@_lat"]);
  const lon = num(n["@_lon"]);
  return lat !== undefined && lon !== undefined && (Math.abs(lat) > 90 || Math.abs(lon) > 180);
}

/**
 * Parses GPX text. Empty text, text without a gpx element, and anything with a DOCTYPE or ENTITY are refused before parsing.
 * Names and notes have the predefined and numeric character references decoded. `maxTags` raises the size cap.
 */
export function parseGpx(xml: string, options: { maxTags?: number } = {}): ParseResult {
  if (typeof xml !== "string" || xml.trim() === "") return { ok: false, error: "not_gpx" };
  if (/<!\s*(DOCTYPE|ENTITY)/i.test(xml)) return { ok: false, error: "doctype_not_allowed" };
  if (!xml.includes("<gpx")) return { ok: false, error: "not_gpx" };
  if (tooComplex(xml, options.maxTags ?? MAX_TAGS)) return { ok: false, error: "too_complex" };

  let doc: Node;
  try {
    doc = parser.parse(protectCdata(xml)) as Node;
  } catch {
    return { ok: false, error: "not_gpx" };
  }
  const gpx = asNode(doc.gpx);
  if (!gpx) return { ok: false, error: "not_gpx" };

  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
  const trks = arr(gpx.trk).map(asNode).filter((t): t is Node => Boolean(t));
  let tracks = trks.flatMap((t) => arr(t.trkseg).map(asNode)).map((seg) => arr(seg?.trkpt).map(point).filter((p): p is TrackPoint => p !== null));
  if (tracks.every((t) => t.length === 0)) {
    tracks = arr(gpx.rte).map(asNode).map((r) => arr(r?.rtept).map(point).filter((p): p is TrackPoint => p !== null));
  }
  tracks = tracks.filter((t) => t.length > 0);
  if (tracks.length === 0) {
    const raw = [...trks.flatMap((t) => arr(t.trkseg).map(asNode)).flatMap((seg) => arr(seg?.trkpt)), ...arr(gpx.rte).map(asNode).flatMap((r) => arr(r?.rtept))];
    return { ok: false, error: raw.some(offEarth) ? "invalid_coordinates" : "no_track_points" };
  }

  const waypoints: Waypoint[] = arr(gpx.wpt).flatMap((w) => {
    const p = point(w);
    if (!p) return [];
    const desc = label(asNode(w)?.desc)?.slice(0, 500);
    return [{ lat: p.lat, lon: p.lon, name: (label(asNode(w)?.name) ?? "").slice(0, 120), ...(desc ? { desc } : {}) }];
  });
  const name = label(trks[0]?.name) ?? label(asNode(gpx.metadata)?.name);
  return { ok: true, tracks, waypoints, name: name?.slice(0, 200) };
}
