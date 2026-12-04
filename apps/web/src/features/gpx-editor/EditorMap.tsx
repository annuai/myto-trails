"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { haversineKm } from "@moto-trails/domain";
import type { GeoJSONSource, Map as MapLibreMap, Marker } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { cssColor, loadMaplibre } from "@/features/map/load-maplibre";
import { OSM_STYLE } from "@/features/map/osm-style";
import { IconButton } from "@/ui/IconButton/IconButton";
import { keptLine, trimmedLines, viewBounds } from "./editor-geojson";
import type { MapMode, Pick } from "./interaction";
import { nearestIndex } from "./model/detect";
import type { View } from "./model/types";

export type EditorMapProps = {
  view: View;
  cursor: number | null;
  mode: MapMode;
  onPick: (pick: Pick) => void;
  onPlaceMove: (id: string, to: { lat: number; lon: number }) => void;
  onCursor: (index: number | null) => void;
  /** The map moves to show the whole route only when this changes (a new file), never on an edit. */
  fitKey: string | number;
  styleUrl?: string;
};

const HINTS: Record<MapMode, string> = {
  idle: "",
  "add-place": "Choose a spot on the map for the new place.",
  "pick-start": "Choose where the route should start.",
  "pick-end": "Choose where the route should end.",
  "pick-point": "Choose a point on the map.",
};

/** How close, in screen units, the pointer must be to the route to show the matching point. */
const HOVER_REACH = 24;
/** Start and end closer than this (a loop) are drawn side by side, so neither letter hides the other. */
const LOOP_KM = 0.03;
const ENDS = [
  { letter: "S", label: "Start", look: "bg-map-start", shift: -16 },
  { letter: "E", label: "End", look: "bg-map-end", shift: 16 },
] as const;

function element(className: string, label: string, text = ""): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", label);
  el.textContent = text;
  return el;
}

type Lib = Awaited<ReturnType<typeof loadMaplibre>>;
type Live = { lib: Lib; map: MapLibreMap; ends: Marker[]; places: globalThis.Map<string, Marker>; cursor: Marker };

/** The route on a map: kept part, trimmed parts, start and end, places. A click picks a point; the parent decides what it means. */
export function EditorMap(props: EditorMapProps) {
  const { view, cursor, mode, fitKey, styleUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL } = props;
  const container = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  // Map listeners are attached once, so they read the newest props from here.
  const latest = useRef(props);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    latest.current = props;
  });

  const fit = useCallback((animate: boolean) => {
    const bounds = viewBounds(latest.current.view);
    if (!bounds) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    live.current?.map.fitBounds(bounds, { padding: 48, maxZoom: 16, animate: animate && !still });
  }, []);

  // Created once per style. Edits only update its sources and markers, so the rider's pan and zoom survive them.
  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    const remove = () => {
      clearTimeout(timeout);
      live.current = null;
      map?.remove();
      map = undefined;
    };
    const fail = () => {
      if (cancelled) return;
      remove();
      setStatus("failed");
    };
    // If the map has not become usable after 20 seconds, say so instead of leaving a blank box.
    const timeout = setTimeout(fail, 20_000);

    (async () => {
      try {
        const lib = await loadMaplibre();
        if (cancelled || !container.current) return;
        const attribution = process.env.NEXT_PUBLIC_MAP_ATTRIBUTION;
        const first = latest.current.view;
        const m = new lib.Map({
          container: container.current,
          style: styleUrl || OSM_STYLE,
          center: [first.lon[0] ?? 0, first.lat[0] ?? 0],
          zoom: 10,
          attributionControl: { compact: true, ...(attribution ? { customAttribution: attribution } : {}) },
        });
        map = m;
        let styled = false;
        m.on("style.load", () => (styled = true));
        // Without a style there is no map at all. A missing tile later is not worth taking the map away for.
        m.on("error", (e) => {
          console.warn("Map error", e.error?.message);
          if (!styled) fail();
        });
        m.on("load", () => {
          try {
            const round = { "line-cap": "round", "line-join": "round" } as const;
            m.addSource("trimmed", { type: "geojson", data: trimmedLines(latest.current.view) });
            m.addSource("route", { type: "geojson", data: keptLine(latest.current.view) });
            m.addLayer({ id: "trimmed-casing", type: "line", source: "trimmed", layout: round, paint: { "line-color": cssColor("--color-map-route-casing"), "line-width": 5 } });
            // Dashed as well as muted, so "cut off" does not rest on colour.
            m.addLayer({ id: "trimmed-line", type: "line", source: "trimmed", paint: { "line-color": cssColor("--color-map-trimmed"), "line-width": 3, "line-dasharray": [2, 1.5] } });
            m.addLayer({ id: "route-casing", type: "line", source: "route", layout: round, paint: { "line-color": cssColor("--color-map-route-casing"), "line-width": 7 } });
            m.addLayer({ id: "route-line", type: "line", source: "route", layout: round, paint: { "line-color": cssColor("--color-accent"), "line-width": 4 } });
            const ends = ENDS.map((end) =>
              new lib.Marker({ element: element(`flex size-8 items-center justify-center rounded-full border-2 border-map-route-casing text-sm font-bold text-white shadow-overlay ${end.look}`, end.label, end.letter) }),
            );
            const dot = element("pointer-events-none size-4 rounded-full border-2 border-map-route-casing bg-foreground shadow-overlay", "Selected point");
            live.current = { lib, map: m, ends, places: new globalThis.Map(), cursor: new lib.Marker({ element: dot }) };
            clearTimeout(timeout);
            setStatus("ready");
            fit(false);
          } catch (error) {
            console.error("Map setup failed", error);
            fail();
          }
        });

        let hovered: number | null = null;
        const hover = (index: number | null) => {
          if (index !== hovered) latest.current.onCursor((hovered = index));
        };
        m.on("mousemove", (e) => {
          const { view: v } = latest.current;
          const { index } = nearestIndex(v, { lat: e.lngLat.lat, lon: e.lngLat.lng });
          if (index < 0) return hover(null);
          const at = m.project([v.lon[index]!, v.lat[index]!]);
          hover(Math.hypot(at.x - e.point.x, at.y - e.point.y) <= HOVER_REACH ? index : null);
        });
        m.on("mouseout", () => hover(null));
        m.on("click", (e) => {
          const latLon = { lat: e.lngLat.lat, lon: e.lngLat.lng };
          const { index } = nearestIndex(latest.current.view, latLon);
          if (index >= 0) latest.current.onPick({ index, latLon });
        });
      } catch {
        fail();
      }
    })();

    return () => {
      cancelled = true;
      remove();
      setStatus("loading");
    };
  }, [styleUrl, fit]);

  useEffect(() => {
    const l = live.current;
    if (status !== "ready" || !l) return;
    (l.map.getSource("route") as GeoJSONSource).setData(keptLine(view));
    (l.map.getSource("trimmed") as GeoJSONSource).setData(trimmedLines(view));

    const last = view.lat.length - 1;
    if (last >= 0) {
      const loop = haversineKm({ lat: view.lat[0]!, lon: view.lon[0]! }, { lat: view.lat[last]!, lon: view.lon[last]! }) < LOOP_KM;
      [0, last].forEach((i, end) => l.ends[end]!.setLngLat([view.lon[i]!, view.lat[i]!]).setOffset([loop ? ENDS[end]!.shift : 0, 0]).addTo(l.map));
    }

    const gone = new Set(l.places.keys());
    for (const place of view.places) {
      gone.delete(place.id);
      let marker = l.places.get(place.id);
      if (!marker) {
        // The box is 44 units square for fingers; the dot inside it is smaller.
        const el = element("flex size-11 cursor-grab items-center justify-center", place.name);
        el.appendChild(document.createElement("span")).className = "size-5 rounded-full border-4 border-accent bg-map-route-casing shadow-overlay";
        const made = new l.lib.Marker({ element: el, draggable: true });
        made.on("dragend", () => {
          const to = made.getLngLat();
          // Put it back first: if the edit changes nothing (it snaps to where it was), the marker must not stay where dropped.
          const now = latest.current.view.places.find((p) => p.id === place.id);
          if (now) made.setLngLat([now.lon, now.lat]);
          latest.current.onPlaceMove(place.id, { lat: to.lat, lon: to.lng });
        });
        made.setLngLat([place.lon, place.lat]).addTo(l.map);
        l.places.set(place.id, (marker = made));
      }
      marker.setLngLat([place.lon, place.lat]);
      marker.getElement().setAttribute("aria-label", place.name);
      marker.getElement().title = place.name;
    }
    for (const id of gone) {
      l.places.get(id)!.remove();
      l.places.delete(id);
    }
  }, [status, view]);

  useEffect(() => {
    const l = live.current;
    if (status !== "ready" || !l) return;
    if (cursor === null || cursor < 0 || cursor >= view.lat.length) l.cursor.remove();
    else l.cursor.setLngLat([view.lon[cursor]!, view.lat[cursor]!]).addTo(l.map);
  }, [status, view, cursor]);

  useEffect(() => {
    if (status === "ready" && live.current) live.current.map.getCanvas().style.cursor = mode === "idle" ? "" : "crosshair";
  }, [status, mode]);

  // The first fit happens on load; this one is for a new file on a map that is already showing.
  const fitted = useRef(fitKey);
  useEffect(() => {
    if (fitted.current === fitKey) return;
    fitted.current = fitKey;
    fit(false);
  }, [fitKey, fit]);

  return (
    <div role="region" aria-label="Map of your route" className="relative isolate h-full min-h-64 w-full bg-surface">
      {status === "failed" ? (
        <p className="flex h-full items-center justify-center p-6 text-center text-muted">The map couldn&apos;t load. The numbers and profile are still correct.</p>
      ) : (
        <>
          {/* MapLibre makes its container `position: relative`, so it is sized by height, not by insets. */}
          <div ref={container} className="h-full w-full" />
          {status === "loading" ? <p className="absolute bottom-3 left-3 rounded-lg bg-surface px-3 py-2 text-sm shadow-overlay">Loading map…</p> : null}
          {status === "ready" ? (
            <div className="absolute right-3 top-3 z-10 flex flex-col gap-2">
              <IconButton label="Zoom in" className="bg-surface shadow-overlay" onClick={() => live.current?.map.zoomIn()}>
                <Glyph d="M10 4v12M4 10h12" />
              </IconButton>
              <IconButton label="Zoom out" className="bg-surface shadow-overlay" onClick={() => live.current?.map.zoomOut()}>
                <Glyph d="M4 10h12" />
              </IconButton>
              <IconButton label="Show the whole route" className="bg-surface shadow-overlay" onClick={() => fit(true)}>
                <Glyph d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />
              </IconButton>
            </div>
          ) : null}
        </>
      )}
      {/* Always present, so screen readers hear the hint when it appears. */}
      <div role="status" className="pointer-events-none absolute left-3 right-20 top-3 z-10">
        {mode !== "idle" && status !== "failed" ? (
          <p className="inline-block rounded-lg bg-foreground px-3 py-2 text-sm text-background shadow-overlay">{HINTS[mode]}</p>
        ) : null}
      </div>
    </div>
  );
}

function Glyph({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
