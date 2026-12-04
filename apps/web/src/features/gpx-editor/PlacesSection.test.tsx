import { fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useReducer, useState } from "react";
import { describe, expect, it } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import { violations } from "@/test-utils/axe";
import type { MapMode, Pick } from "./interaction";
import { snapshotOf } from "./model/fixtures";
import { historyReducer, initHistory } from "./model/history";
import type { History } from "./model/types";
import { buildView } from "./model/view";
import { PlacesSection } from "./PlacesSection";

const ride = snapshotOf(line(49), '<wpt lat="11.62" lon="76.1"><name>Tea stall</name></wpt>');
let history: History;
let mode: MapMode;

function Harness({ pending = null }: { pending?: Pick | null }) {
  const [h, dispatch] = useReducer(historyReducer, ride, initHistory);
  const [mapMode, setMapMode] = useState<MapMode>("idle");
  const [pendingPlace, setPending] = useState(pending);
  useEffect(() => {
    history = h;
    mode = mapMode;
  });
  return (
    <PlacesSection snapshot={h.present} view={buildView(h.present)} units="metric" commit={(snapshot) => dispatch({ type: "commit", snapshot })}
      mapMode={mapMode} setMapMode={setMapMode} pendingPlace={pendingPlace} clearPending={() => setPending(null)} />
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const places = () => history.present.edits.places;
const spot: Pick = { index: 10, latLon: { lat: 11.61, lon: 76.1 } };

describe("places", () => {
  it("lists each place with how far along it is", () => {
    render(<Harness />);
    expect(screen.getByRole("listitem")).toHaveTextContent("Tea stall · 2.2 km");
  });

  it("names a spot chosen on the map", () => {
    render(<Harness pending={spot} />);
    expect(screen.getByLabelText("Name")).toHaveFocus();
    type("Name", "  Fuel  ");
    type("Note (optional)", "Open late");
    fireEvent.click(button("Save place"));
    expect(places()[1]).toMatchObject({ name: "Fuel", note: "Open late", lat: 11.61 });
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Fuel · 1.1 km");
  });

  it("asks for a name", () => {
    render(<Harness pending={spot} />);
    type("Name", "   ");
    fireEvent.click(button("Save place"));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name for this place.");
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(places()).toHaveLength(1);
  });

  it("limits name and note length", () => {
    render(<Harness pending={spot} />);
    expect(screen.getByLabelText("Name")).toHaveAttribute("maxlength", "120");
    expect(screen.getByLabelText("Name")).toBeRequired();
    expect(screen.getByLabelText("Note (optional)")).toHaveAttribute("maxlength", "500");
  });

  it("edits and deletes, each as one undo step", () => {
    render(<Harness />);
    fireEvent.click(button("Edit Tea stall"));
    type("Name", "Chai stop");
    fireEvent.click(button("Save place"));
    expect(places()[0]!.name).toBe("Chai stop");
    fireEvent.click(button("Delete Chai stop"));
    expect(places()).toEqual([]);
    expect(history.past).toHaveLength(2);
  });

  it("adds no undo step when nothing changed, and Escape closes the form", () => {
    render(<Harness />);
    fireEvent.click(button("Edit Tea stall"));
    fireEvent.click(button("Save place"));
    fireEvent.click(button("Edit Tea stall"));
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Escape" });
    expect(screen.queryByRole("form")).toBeNull();
    expect(history.past).toHaveLength(0);
  });

  it("switches map picking on and off", () => {
    render(<Harness />);
    fireEvent.click(button("Add place"));
    expect(mode).toBe("add-place");
    fireEvent.click(button("Cancel adding"));
    expect(mode).toBe("idle");
  });

  it("adds a place at a distance, held to the route", () => {
    render(<Harness />);
    fireEvent.click(button("Add at km"));
    fireEvent.click(button("Save place"));
    expect(screen.getByText("Enter how far along the route it is.")).toBeInTheDocument();
    type("Distance from the start (km)", "999");
    type("Name", "Finish");
    fireEvent.click(button("Save place"));
    expect(places()[1]).toMatchObject({ name: "Finish", lat: buildView(ride).lat[48] });
  });

  it("has no axe violations, with the form and its errors", async () => {
    const { container } = render(<Harness />);
    fireEvent.click(button("Add at km"));
    fireEvent.click(button("Save place"));
    expect(await violations(container)).toEqual([]);
  });
});
