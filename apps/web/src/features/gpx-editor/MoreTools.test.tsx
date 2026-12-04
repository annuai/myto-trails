import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useReducer, useState } from "react";
import { describe, expect, it } from "vitest";
import { line, makeGpx, type P } from "@/lib/gpx/fixtures";
import { violations } from "@/test-utils/axe";
import type { MapMode, Pick } from "./interaction";
import { snapshotOf } from "./model/fixtures";
import type { Units } from "./model/format";
import { historyReducer, initHistory } from "./model/history";
import type { Snapshot } from "./model/types";
import { buildView } from "./model/view";
import { MoreTools } from "./MoreTools";

/** The editor's part of the bargain: history, the map mode, and handing picks back. */
function Harness({ initial, units, onSnapshot }: { initial: Snapshot; units: Units; onSnapshot: (s: Snapshot) => void }) {
  const [history, dispatch] = useReducer(historyReducer, initial, initHistory);
  const [mode, setMode] = useState<MapMode>("idle");
  const [pick, setPick] = useState<Pick | null>(null);
  const view = buildView(history.present);
  useEffect(() => {
    onSnapshot(history.present);
  }, [history.present, onSnapshot]);
  const choose = (index: number, latLon = { lat: view.lat[index]!, lon: view.lon[index]! }) => {
    if (mode !== "pick-point") return;
    setPick({ index, latLon });
    setMode("idle");
  };
  return (
    <>
      <p data-testid="mode">{mode}</p>
      {[2, 5, 8].map((i) => (
        <button key={i} type="button" onClick={() => choose(i)}>map {i}</button>
      ))}
      <button type="button" onClick={() => choose(view.lat.length - 1, { lat: 13, lon: view.lon[0]! })}>map far away</button>
      <button type="button" onClick={() => setMode("idle")}>press escape</button>
      <button type="button" onClick={() => dispatch({ type: "undo" })}>undo</button>
      <MoreTools snapshot={history.present} view={view} units={units} commit={(snapshot) => dispatch({ type: "commit", snapshot })} mapMode={mode} setMapMode={setMode} pick={pick} />
    </>
  );
}

async function open(initial = snapshotOf(), units: Units = "metric") {
  const seen = { snapshot: initial };
  const rendered = render(<Harness initial={initial} units={units} onSnapshot={(s) => (seen.snapshot = s)} />);
  fireEvent.click(screen.getByText("More tools"));
  await screen.findByRole("heading", { name: "Reverse" });
  const view = () => buildView(seen.snapshot);
  return { ...rendered, seen, view, initial };
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const tool = (name: string) => within(screen.getByRole("region", { name }));
const mode = () => screen.getByTestId("mode").textContent;

describe("MoreTools", () => {
  it("is closed until asked for", () => {
    const initial = snapshotOf();
    render(<Harness initial={initial} units="metric" onSnapshot={() => {}} />);
    expect(screen.getByText("More tools").closest("details")).not.toHaveAttribute("open");
    expect(screen.queryByRole("button", { name: "Reverse route" })).toBeNull();
  });

  it("has no accessibility violations when open", async () => {
    const { container } = await open();
    expect(await violations(container)).toEqual([]);
  });

  it("reverses, and undo brings it back", async () => {
    const { seen, initial, view } = await open();
    const first = view().lat[0];
    click("Reverse route");
    expect(view().lat[10]).toBe(first);
    click("undo");
    expect(seen.snapshot).toBe(initial);
  });

  it("cuts the section between two picked points", async () => {
    const { seen, initial, view } = await open();
    click("Choose two points");
    expect(mode()).toBe("pick-point");
    click("map 8");
    expect(screen.getByText("Now choose the second point.")).toBeInTheDocument();
    expect(mode()).toBe("pick-point");
    click("map 2");
    expect(screen.getByText(/The chosen section is 6\d\d m long/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cut" })).toHaveFocus();
    expect(seen.snapshot).toBe(initial);
    click("Cut");
    // Points 2 to 8, both included.
    expect(view().lat.length).toBe(4);
    click("undo");
    expect(seen.snapshot).toBe(initial);
  });

  it("stays cancelled after Esc, and ignores the spot chosen before", async () => {
    await open();
    click("Choose two points");
    click("map 2");
    click("press escape");
    expect(mode()).toBe("idle");
    expect(screen.getByRole("button", { name: "Choose two points" })).toBeInTheDocument();
  });

  it("refuses a cut of one point", async () => {
    await open();
    click("Choose two points");
    click("map 5");
    click("map 5");
    expect(screen.getByText(/Those are the same point/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cut" })).toBeNull();
  });

  it("removes GPS spikes", async () => {
    const points: P[] = line(11).map((p, i) => (i === 5 ? { ...p, lat: p.lat + 0.2 } : p));
    const { seen, initial, view } = await open(snapshotOf(points));
    click("Remove 1 point");
    expect(view().lat.length).toBe(10);
    expect(screen.getByText("No spikes found.")).toBeInTheDocument();
    click("undo");
    expect(seen.snapshot).toBe(initial);
  });

  it("shows the effect of reducing points before doing it", async () => {
    // A straight line: only the two ends are needed, apart from a point every kilometre.
    const { seen, initial, view } = await open(snapshotOf(line(101)));
    const slider = screen.getByRole("slider", { name: "The line may move by up to 5 m" });
    fireEvent.change(slider, { target: { value: "10" } });
    expect(slider).toHaveAccessibleName("The line may move by up to 10 m");
    const readout = tool("Reduce points").getByRole("status");
    expect(readout).toHaveTextContent(/^101 points become \d+\. About 1 KB of the 5 MB upload limit\./);
    expect(seen.snapshot).toBe(initial);
    click("Reduce points");
    expect(seen.snapshot.edits.simplifyM).toBe(10);
    expect(view().lat.length).toBeLessThan(20);
    expect(readout).toHaveTextContent(`101 points become ${view().lat.length}.`);
    expect(screen.getByRole("button", { name: "Reduce points" })).toBeDisabled();
    click("Keep every point");
    expect(view().lat.length).toBe(101);
    click("undo");
    click("undo");
    expect(seen.snapshot).toBe(initial);
  });

  it("extends an end with a straight line only after confirming", async () => {
    const { seen, initial, view } = await open();
    click("Extend the end");
    click("map far away");
    expect(screen.getByText(/Adds a straight line of .* to the end\. It does not follow roads\./)).toBeInTheDocument();
    expect(seen.snapshot).toBe(initial);
    click("Add straight line");
    expect(view().lat[view().lat.length - 1]).toBe(13);
    click("undo");
    expect(seen.snapshot).toBe(initial);
  });

  it("joins another file and its places, warning about a wide gap", async () => {
    const { container, seen, initial, view } = await open();
    const far = makeGpx(line(5).map((p) => ({ ...p, lat: p.lat + 1 })), '<wpt lat="12.6" lon="76.1"><name>Tea stall</name></wpt>');
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await act(async () => fireEvent.change(input, { target: { files: [new File([far], "b.gpx")] } }));
    expect(await screen.findByText("Added, with a wide gap")).toBeInTheDocument();
    expect(view().lat.length).toBe(16);
    expect(view().places.map((p) => p.name)).toEqual(["Tea stall"]);
    click("undo");
    expect(seen.snapshot).toBe(initial);
    expect(screen.queryByText("Added, with a wide gap")).toBeNull();
  });

  it("says what is wrong with a file that cannot be joined", async () => {
    const { container, seen, initial } = await open();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await act(async () => fireEvent.change(input, { target: { files: [new File(["hello"], "b.gpx")] } }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This does not look like a GPX file.");
    expect(seen.snapshot).toBe(initial);
  });

  it("uses the chosen units", async () => {
    await open(snapshotOf(), "imperial");
    expect(screen.getByRole("slider")).toHaveAccessibleName("The line may move by up to 16 ft");
  });
});
