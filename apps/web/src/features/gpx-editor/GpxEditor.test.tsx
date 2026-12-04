import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { line, makeGpx } from "@/lib/gpx/fixtures";
import { editorLinks } from "@/lib/gpx-editor-links";
import { violations } from "@/test-utils/axe";
import { GpxEditor } from "./GpxEditor";
import type { MapMode, Pick } from "./interaction";
import { snapshotOf } from "./model/fixtures";
import type { Snapshot, View } from "./model/types";
import type { SessionStore } from "./session-store";

const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ trackEditorAction: track }));

// The map and the two sections are tested on their own; these stand-ins expose what the editor passes to them.
vi.mock("./EditorMap", () => ({
  EditorMap: ({ view, cursor, mode, onPick, fitKey }: { view: View; cursor: number | null; mode: MapMode; onPick: (p: Pick) => void; fitKey: number }) => (
    <div data-testid="map" data-mode={mode} data-cursor={cursor ?? ""} data-points={view.lat.length} data-fit={fitKey}>
      <button type="button" onClick={() => onPick({ index: 5, latLon: { lat: view.lat[5]!, lon: view.lon[5]! } })}>Pick point 5</button>
    </div>
  ),
}));
vi.mock("./StartEndSection", () => ({
  StartEndSection: ({ setMapMode }: { setMapMode: (m: MapMode) => void }) => (
    <button type="button" onClick={() => setMapMode("pick-start")}>Set start on map</button>
  ),
}));
vi.mock("./PlacesSection", () => ({
  PlacesSection: ({ pendingPlace, setMapMode }: { pendingPlace: Pick | null; setMapMode: (m: MapMode) => void }) => (
    <div>
      <button type="button" onClick={() => setMapMode("add-place")}>Add place</button>
      {pendingPlace ? <p>Pending place at {pendingPlace.index}</p> : null}
    </div>
  ),
}));

const links = editorLinks({ SITE_URL: "http://localhost:3000" });

function fakeStore(saved: Snapshot | null = null) {
  return { load: vi.fn(async () => saved), save: vi.fn<SessionStore["save"]>(), flush: vi.fn(async () => {}), clear: vi.fn(async () => {}) };
}

const gpxFile = (text: string, name = "ride.gpx") => new File([text], name, { type: "application/gpx+xml" });
const fileInput = (root: ParentNode = document) => root.querySelector<HTMLInputElement>('input[type="file"]')!;
const nameField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Route name" });

async function openEmpty(store = fakeStore()) {
  const rendered = render(<GpxEditor links={links} store={store} />);
  await screen.findByRole("button", { name: "Try a sample route" });
  return { ...rendered, store };
}

async function importFile(text = makeGpx(line(60))) {
  const opened = await openEmpty();
  fireEvent.change(fileInput(), { target: { files: [gpxFile(text)] } });
  await screen.findByRole("textbox", { name: "Route name" });
  return opened;
}

const rename = (value: string) => {
  fireEvent.change(nameField(), { target: { value } });
  fireEvent.blur(nameField());
};
const undoKey = (extra: KeyboardEventInit = {}, target: Element | Window = window) => fireEvent.keyDown(target, { key: "z", ctrlKey: true, ...extra });

afterEach(() => {
  vi.unstubAllGlobals();
  track.mockClear();
});

describe("GpxEditor: opening a route", () => {
  it("starts with one clear job, the privacy promise and no editing controls", async () => {
    const { container } = await openEmpty();
    expect(screen.getByRole("heading", { level: 1, name: "Tidy up your ride" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose file" })).toBeInTheDocument();
    expect(screen.getByText(/Your file stays in this browser/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Moto Trails" })).toHaveAttribute("href", links.mainSite);
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(container.firstElementChild).toHaveAttribute("data-ph-block");
    expect(await violations(container)).toEqual([]);
  });

  it("shows the route's name and numbers after an import, and saves it", async () => {
    const { store, container } = await importFile();
    expect(nameField().value).toBe("Test track");
    // 60 points about 111 m apart.
    expect(screen.getByText("Distance").nextElementSibling).toHaveTextContent("6.6 km");
    expect(screen.getByText("Climb").nextElementSibling).toHaveTextContent("Not recorded");
    expect(screen.getByText("Ready to upload")).toBeInTheDocument();
    expect(screen.getByTestId("map")).toHaveAttribute("data-fit", "1");
    expect(store.save).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(await violations(container)).toEqual([]);
  });

  it("says why a short route cannot be uploaded", async () => {
    await importFile(makeGpx(line(3)));
    expect(screen.getByText("Not ready to upload yet")).toBeInTheDocument();
    expect(screen.getByText(/needs at least 50 points or 500 m/)).toBeInTheDocument();
  });

  it("states the problem with a bad file and stays on the first screen", async () => {
    const { store } = await openEmpty();
    fireEvent.change(fileInput(), { target: { files: [gpxFile("hello")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("This does not look like a GPX file.");
    expect(screen.getByRole("button", { name: "Choose file" })).toBeEnabled();
    expect(store.save).not.toHaveBeenCalled();
  });

  it("notes when separate parts were joined", async () => {
    const second = '<trk><trkseg><trkpt lat="12" lon="76"/><trkpt lat="12.001" lon="76"/></trkseg></trk>';
    await importFile(makeGpx(line(60), second));
    expect(screen.getByText("2 separate parts joined into one route")).toBeInTheDocument();
  });

  it("opens the sample route", async () => {
    const text = readFileSync(join(__dirname, "../../../public/gpx-editor/sample.gpx"), "utf8");
    const fetch = vi.fn(async () => new Response(text));
    vi.stubGlobal("fetch", fetch);
    await openEmpty();
    fireEvent.click(screen.getByRole("button", { name: "Try a sample route" }));
    await screen.findByRole("textbox", { name: "Route name" }, { timeout: 5000 });
    expect(fetch).toHaveBeenCalledWith("/gpx-editor/sample.gpx");
    expect(nameField().value).toBe("Sample ride: Manchanabele Dam");
    expect(screen.getByText("Ready to upload")).toBeInTheDocument();
  });

  it("says so when the sample cannot be fetched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    await openEmpty();
    fireEvent.click(screen.getByRole("button", { name: "Try a sample route" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The sample route couldn't load");
  });
});

describe("GpxEditor: editing", () => {
  it("undoes and redoes from the keyboard, but leaves text fields to their own undo", async () => {
    await importFile();
    rename("Ghat road");
    undoKey({}, nameField());
    expect(nameField().value).toBe("Ghat road");
    undoKey();
    expect(nameField().value).toBe("Test track");
    undoKey({ shiftKey: true });
    expect(nameField().value).toBe("Ghat road");
    undoKey({ ctrlKey: false, metaKey: true });
    expect(nameField().value).toBe("Test track");
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(nameField().value).toBe("Ghat road");
  });

  it("treats a whole rename as one undo step", async () => {
    await importFile();
    fireEvent.change(nameField(), { target: { value: "G" } });
    fireEvent.change(nameField(), { target: { value: "Gh" } });
    fireEvent.blur(nameField());
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(nameField().value).toBe("Test track");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });

  it("sends a map pick where the current mode says, then returns to idle", async () => {
    await importFile();
    const map = screen.getByTestId("map");
    fireEvent.click(screen.getByText("Pick point 5"));
    expect(map).toHaveAttribute("data-cursor", "5");
    expect(map).toHaveAttribute("data-points", "60");

    fireEvent.click(screen.getByText("Set start on map"));
    expect(map).toHaveAttribute("data-mode", "pick-start");
    fireEvent.click(screen.getByText("Pick point 5"));
    expect(map).toHaveAttribute("data-points", "55");
    expect(map).toHaveAttribute("data-mode", "idle");
    undoKey();
    expect(map).toHaveAttribute("data-points", "60");

    fireEvent.click(screen.getByText("Add place"));
    fireEvent.click(screen.getByText("Pick point 5"));
    expect(screen.getByText("Pending place at 5")).toBeInTheDocument();
    expect(map).toHaveAttribute("data-mode", "idle");
  });

  it("cancels a map selection with Esc or the Cancel button", async () => {
    await importFile();
    const map = screen.getByTestId("map");
    fireEvent.click(screen.getByText("Set start on map"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(map).toHaveAttribute("data-mode", "idle");
    fireEvent.click(screen.getByText("Add place"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel selection" }));
    expect(map).toHaveAttribute("data-mode", "idle");
  });

  it("exports a file under a safe name", async () => {
    const create = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await importFile();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const dialog = screen.getByRole("dialog", { name: "Export GPX" });
    // This file has neither times nor places, so neither choice is offered.
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "File name" }), { target: { value: "My ride/1.gpx" } });
    expect(await violations(document.body)).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Download" }));
    expect(create).toHaveBeenCalledTimes(1);
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe("My-ride-1.gpx");
    expect(screen.getByText("Saved My-ride-1.gpx")).toBeInTheDocument();
    click.mockRestore();
  });

  it("offers timestamps (on) and places when the file has them", async () => {
    const timed = makeGpx(line(60, undefined, { time: (i) => i * 60_000 }), '<wpt lat="11.6" lon="76.1"><name>Tea stall</name></wpt>');
    await importFile(timed);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByRole("checkbox", { name: "Keep timestamps" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Include places" })).toBeChecked();
  });

  it("replaces the route from the menu", async () => {
    await importFile();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Import new GPX" }));
    const dialog = screen.getByRole("dialog", { name: "Import new GPX" });
    fireEvent.change(fileInput(dialog), { target: { files: [gpxFile(makeGpx(line(80)))] } });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("map")).toHaveAttribute("data-points", "80");
    expect(screen.getByTestId("map")).toHaveAttribute("data-fit", "2");
  });

  it("clears the route only after confirming", async () => {
    const { store } = await importFile();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear from this device" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(store.clear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear from this device" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear route" }));
    expect(store.clear).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Try a sample route" })).toBeInTheDocument();
  });

  it("shows short help", async () => {
    await importFile();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Help" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Help" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    expect(screen.getByRole("dialog", { name: "Help" })).toHaveTextContent("Your original file is never changed");
  });
});

describe("GpxEditor: units and statistics", () => {
  it("switches units from the menu and remembers the choice", async () => {
    // A stand-in: under newer Node versions the test environment has no localStorage of its own.
    const saved = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
    const { unmount } = await importFile();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("button", { name: "Kilometres" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Miles" }));
    expect(screen.getByRole("button", { name: "Miles" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Distance").nextElementSibling).toHaveTextContent("4.1 mi");
    expect(saved.get("mt-gpx-units")).toBe("imperial");
    unmount();
    await importFile();
    expect(screen.getByText("Distance").nextElementSibling).toHaveTextContent("4.1 mi");
  });

  it("counts an import and an export by action name only", async () => {
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await importFile();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(track.mock.calls).toEqual([["import"], ["export"]]);
    click.mockRestore();
  });

  it("counts the sample as a sample, and a bad file not at all", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(makeGpx(line(60)))));
    await openEmpty();
    fireEvent.change(fileInput(), { target: { files: [gpxFile("hello")] } });
    await screen.findByRole("alert");
    expect(track).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try a sample route" }));
    await screen.findByRole("textbox", { name: "Route name" });
    expect(track.mock.calls).toEqual([["sample"]]);
  });
});

describe("GpxEditor: saved work", () => {
  it("reopens the saved route and offers to start over", async () => {
    const saved = snapshotOf();
    const store = fakeStore(saved);
    const { container } = render(<GpxEditor links={links} store={store} />);
    expect(await screen.findByText("Picked up where you left off")).toBeInTheDocument();
    expect(nameField().value).toBe(saved.edits.name);
    expect(await violations(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Clear route" })));
    expect(store.clear).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Try a sample route" })).toBeInTheDocument();
  });

  it("opens the first screen when storage fails", async () => {
    const store = { ...fakeStore(), load: vi.fn(async () => Promise.reject(new Error("no storage"))) };
    render(<GpxEditor links={links} store={store} />);
    expect(await screen.findByRole("button", { name: "Try a sample route" })).toBeInTheDocument();
  });
});
