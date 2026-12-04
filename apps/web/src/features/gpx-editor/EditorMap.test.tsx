import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import { violations } from "@/test-utils/axe";

// A stand-in for MapLibre, which needs WebGL: it records what the component asks of it.
const fake = vi.hoisted(() => {
  type Handler = (event?: unknown) => void;
  const maps: FakeMap[] = [];
  const markers: FakeMarker[] = [];
  class FakeMap {
    handlers: Record<string, Handler> = {};
    sources: Record<string, { setData: ReturnType<typeof vi.fn> }> = {};
    canvas = document.createElement("canvas");
    fitBounds = vi.fn();
    remove = vi.fn();
    zoomIn = vi.fn();
    zoomOut = vi.fn();
    constructor() {
      maps.push(this);
    }
    on(name: string, handler: Handler) {
      this.handlers[name] = handler;
    }
    addSource(id: string) {
      this.sources[id] = { setData: vi.fn() };
    }
    getSource(id: string) {
      return this.sources[id];
    }
    addLayer() {}
    getCanvas() {
      return this.canvas;
    }
    project() {
      return { x: 0, y: 0 };
    }
  }
  class FakeMarker {
    handlers: Record<string, Handler> = {};
    at: [number, number] = [0, 0];
    element: HTMLElement;
    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
      markers.push(this);
    }
    setLngLat(at: [number, number]) {
      this.at = at;
      return this;
    }
    getLngLat() {
      return { lng: this.at[0], lat: this.at[1] };
    }
    setOffset() {
      return this;
    }
    addTo() {
      return this;
    }
    remove = vi.fn();
    on(name: string, handler: Handler) {
      this.handlers[name] = handler;
    }
    getElement() {
      return this.element;
    }
  }
  return { maps, markers, FakeMap, FakeMarker, broken: false };
});

vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/features/map/load-maplibre", () => ({
  cssColor: (token: string) => token,
  loadMaplibre: async () => {
    if (fake.broken) throw new Error("WebGL is not available");
    return { Map: fake.FakeMap, Marker: fake.FakeMarker };
  },
}));

import { EditorMap, type EditorMapProps } from "./EditorMap";
import { addPlace, setTrim } from "./model/edits";
import { snapshotOf } from "./model/fixtures";
import { buildView } from "./model/view";

const snapshot = addPlace(snapshotOf(line(11)), { lat: 11.605, lon: 76.1, name: "Water" });
const props: EditorMapProps = { view: buildView(snapshot), cursor: null, mode: "idle", fitKey: 1, onPick: vi.fn(), onPlaceMove: vi.fn(), onCursor: vi.fn() };

async function ready(p: EditorMapProps = props) {
  const result = render(<EditorMap {...p} />);
  await act(async () => {});
  act(() => fake.maps[0]!.handlers.load!());
  return result;
}

beforeEach(() => {
  fake.maps.length = 0;
  fake.markers.length = 0;
  fake.broken = false;
  vi.clearAllMocks();
});

describe("EditorMap", () => {
  it("keeps one map across edits and fits only for a new file", async () => {
    const { rerender, unmount } = await ready();
    const map = fake.maps[0]!;
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const view = buildView(setTrim(snapshot, { startKm: 0.3 }));
    rerender(<EditorMap {...props} view={view} />);
    expect(fake.maps).toHaveLength(1);
    expect(map.sources.route!.setData).toHaveBeenCalledTimes(2);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    rerender(<EditorMap {...props} view={view} fitKey={2} />);
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
    unmount();
    expect(map.remove).toHaveBeenCalled();
  });

  it("marks the start and end with letters and each place by name", async () => {
    await ready();
    expect(fake.markers.map((m) => m.element.getAttribute("aria-label"))).toEqual(["Start", "End", "Selected point", "Water"]);
    expect(fake.markers.slice(0, 2).map((m) => m.element.textContent)).toEqual(["S", "E"]);
  });

  it("reports a click as the nearest point, and a dragged place", async () => {
    await ready();
    act(() => fake.maps[0]!.handlers.click!({ lngLat: { lat: 11.6031, lng: 76.2 } }));
    expect(props.onPick).toHaveBeenCalledWith({ index: 3, latLon: { lat: 11.6031, lon: 76.2 } });
    const place = fake.markers[3]!;
    place.setLngLat([76.3, 11.7]);
    act(() => place.handlers.dragend!());
    expect(props.onPlaceMove).toHaveBeenCalledWith(snapshot.edits.places[0]!.id, { lat: 11.7, lon: 76.3 });
  });

  it("zooms, fits, and explains the current mode", async () => {
    const { rerender, container } = await ready();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Show the whole route" }));
    expect(fake.maps[0]!.zoomIn).toHaveBeenCalled();
    expect(fake.maps[0]!.fitBounds).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    rerender(<EditorMap {...props} mode="pick-start" />);
    expect(screen.getByRole("status")).toHaveTextContent(/^Choose where the route should start\.$/);
    expect(await violations(container)).toEqual([]);
  });

  it("says so when the map cannot load", async () => {
    fake.broken = true;
    render(<EditorMap {...props} />);
    expect(await screen.findByText("The map couldn't load. The numbers and profile are still correct.")).toBeInTheDocument();
  });
});
