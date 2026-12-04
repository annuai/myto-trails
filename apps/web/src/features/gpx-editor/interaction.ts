// The contract between the editor, its map and its sheet sections: what a click currently means, and the point it picked.

/** What the next click on the map or profile does. */
export type MapMode = "idle" | "add-place" | "pick-start" | "pick-end" | "pick-point";

/** A picked spot: the nearest index of the visible track, and the clicked position (which may be off the track). */
export type Pick = { index: number; latLon: { lat: number; lon: number } };
