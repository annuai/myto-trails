// The editor map's shapes, built from the view. Pure, so they can be tested without a map. GeoJSON order is [lon, lat].

import type { View } from "./model/types";

type Position = [number, number];
type Line<G> = { type: "Feature"; properties: Record<string, never>; geometry: G };

function positions(track: { lat: Float64Array; lon: Float64Array }, from = 0, to = track.lat.length - 1): Position[] {
  const out: Position[] = [];
  for (let i = from; i <= to; i++) out.push([track.lon[i]!, track.lat[i]!]);
  return out;
}

/** The route as it will be exported. */
export function keptLine(view: Pick<View, "lat" | "lon">): Line<{ type: "LineString"; coordinates: Position[] }> {
  const coordinates = positions(view);
  // A line needs two positions; MapLibre rejects a shorter one.
  return { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coordinates.length > 1 ? coordinates : [] } };
}

/** What the trim hides at either end. Each part includes the point where it meets the kept route, so no gap is drawn. */
export function trimmedLines({ full, trimInFull }: Pick<View, "full" | "trimInFull">): Line<{ type: "MultiLineString"; coordinates: Position[][] }> {
  const coordinates = [positions(full, 0, trimInFull.start), positions(full, trimInFull.end)].filter((part) => part.length > 1);
  return { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates } };
}

/** The box around everything drawn, as [southwest, northeast]; null when there is nothing. */
export function viewBounds(view: Pick<View, "lat" | "lon" | "full">): [Position, Position] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  // A loop, not Math.min(...array): spreading 100,000 points overflows the stack.
  for (const track of [view, view.full]) {
    for (let i = 0; i < track.lat.length; i++) {
      west = Math.min(west, track.lon[i]!);
      east = Math.max(east, track.lon[i]!);
      south = Math.min(south, track.lat[i]!);
      north = Math.max(north, track.lat[i]!);
    }
  }
  return west <= east ? [[west, south], [east, north]] : null;
}
