import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useReducer, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import { violations } from "@/test-utils/axe";
import type { MapMode } from "./interaction";
import { snapshotOf } from "./model/fixtures";
import { historyReducer, initHistory } from "./model/history";
import type { Units } from "./model/format";
import type { History, Snapshot } from "./model/types";
import { buildView } from "./model/view";
import { StartEndSection } from "./StartEndSection";
import { downsample } from "./TrimProfile";

// 49 points 111 m apart: 5.3 km.
const ride = snapshotOf(line(49, undefined, { ele: (i) => 500 + i }));
let history: History;
let mode: MapMode;

function Harness({ initial, units = "metric", startMode = "idle" }: { initial: Snapshot; units?: Units; startMode?: MapMode }) {
  const [h, dispatch] = useReducer(historyReducer, initial, initHistory);
  const [mapMode, setMapMode] = useState<MapMode>(startMode);
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => {
    history = h;
    mode = mapMode;
  });
  return (
    <StartEndSection snapshot={h.present} view={buildView(h.present)} units={units} cursor={cursor} onCursor={setCursor} mapMode={mapMode} setMapMode={setMapMode}
      commit={(snapshot) => dispatch({ type: "commit", snapshot })} preview={(snapshot) => dispatch({ type: "replace", snapshot })} onTrimCommit={() => dispatch({ type: "commit" })} />
  );
}

const start = () => screen.getByRole("slider", { name: "Start of route" });
const end = () => screen.getByRole("slider", { name: "End of route" });
const km = (element: HTMLElement) => Number(element.getAttribute("aria-valuenow"));
const press = (element: HTMLElement, key: string, shiftKey = false) => fireEvent.keyDown(element, { key, shiftKey });

/** The chart is 100 wide on screen, so a pointer's x is the percentage along the route. */
function sizeChart() {
  vi.spyOn(screen.getByTestId("trim-plot"), "getBoundingClientRect").mockReturnValue({ left: 0, width: 100 } as DOMRect);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("trim handles", () => {
  it("are sliders that say where they are", () => {
    render(<Harness initial={ride} />);
    expect(start()).toHaveAttribute("aria-valuetext", "Start at 0 m of 5.3 km");
    expect(end()).toHaveAttribute("aria-valuetext", "End at 5.3 km of 5.3 km");
    expect(start()).toHaveAttribute("aria-valuemin", "0");
    expect(km(end())).toBe(Number(end().getAttribute("aria-valuemax")));
  });

  it("move by arrow, Shift, page and Home/End keys, never crossing", () => {
    render(<Harness initial={ride} />);
    press(start(), "ArrowRight");
    expect(km(start())).toBeCloseTo(0.111, 2);
    press(start(), "ArrowRight", true);
    expect(km(start())).toBeCloseTo(1.112, 2);
    press(start(), "ArrowLeft", true);
    expect(km(start())).toBeCloseTo(0.111, 2);
    press(start(), "PageUp");
    expect(km(start())).toBeCloseTo(5.114, 2);
    press(start(), "PageDown");
    expect(km(start())).toBeCloseTo(0.111, 2);
    press(start(), "End");
    expect(history.present.edits.trim).toEqual({ start: 47, end: 48 });
    press(start(), "Home");
    expect(km(start())).toBe(0);
    press(end(), "Home");
    expect(history.present.edits.trim).toEqual({ start: 0, end: 1 });
  });

  it("still move when points are further apart than a step", () => {
    render(<Harness initial={snapshotOf(line(5, undefined, { step: 0.01 }))} />);
    press(start(), "ArrowRight");
    expect(history.present.edits.trim.start).toBe(1);
  });

  it("make one undo step, 400 ms after the last key", () => {
    vi.useFakeTimers();
    render(<Harness initial={ride} />);
    press(start(), "ArrowRight");
    act(() => vi.advanceTimersByTime(300));
    press(start(), "ArrowRight");
    act(() => vi.advanceTimersByTime(399));
    expect(history.past).toHaveLength(0);
    act(() => vi.advanceTimersByTime(1));
    expect(history.past).toEqual([ride]);
    expect(history.present.edits.trim.start).toBe(2);
  });

  it("finish the change at once on leaving the handle", () => {
    render(<Harness initial={ride} />);
    press(end(), "ArrowLeft");
    fireEvent.blur(end());
    expect(history.past).toEqual([ride]);
  });

  it("follow a pointer drag and commit on release", () => {
    render(<Harness initial={ride} />);
    sizeChart();
    // jsdom has no PointerEvent, so a MouseEvent stands in to carry clientX.
    const pointer = (type: string, clientX: number) => fireEvent(start(), new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));
    pointer("pointerdown", 0);
    pointer("pointermove", 25);
    pointer("pointermove", 50);
    expect(history.past).toHaveLength(0);
    pointer("pointerup", 50);
    expect(history.past).toEqual([ride]);
    expect(history.present.edits.trim.start).toBe(24);
  });
});

describe("distance fields", () => {
  it("apply on Enter, held inside the route and in order", () => {
    render(<Harness initial={ride} />);
    const from = screen.getByLabelText("Start at (km)");
    const to = screen.getByLabelText("End at (km)");
    fireEvent.change(to, { target: { value: "999" } });
    fireEvent.keyDown(to, { key: "Enter" });
    expect(to).toHaveValue(5.34);
    expect(history.past).toHaveLength(0);
    fireEvent.change(to, { target: { value: "2" } });
    fireEvent.blur(to);
    expect(history.present.edits.trim.end).toBe(18);
    fireEvent.change(from, { target: { value: "50" } });
    fireEvent.keyDown(from, { key: "Enter" });
    expect(history.present.edits.trim).toEqual({ start: 17, end: 18 });
    fireEvent.change(from, { target: { value: "-3" } });
    fireEvent.keyDown(from, { key: "Enter" });
    expect(from).toHaveValue(0);
    expect(history.past).toHaveLength(3);
  });

  it("ignore an empty field and use miles when chosen", () => {
    render(<Harness initial={ride} units="imperial" />);
    const from = screen.getByLabelText("Start at (mi)");
    fireEvent.change(from, { target: { value: "" } });
    fireEvent.blur(from);
    expect(history.past).toHaveLength(0);
    fireEvent.change(from, { target: { value: "1" } });
    fireEvent.blur(from);
    expect(history.present.edits.trim.start).toBe(14);
  });
});

describe("start and end", () => {
  it("offers start or end at a point chosen on the chart", () => {
    render(<Harness initial={ride} />);
    sizeChart();
    fireEvent.click(screen.getByTestId("trim-plot"), { clientX: 50 });
    const chosen = screen.getByRole("group", { name: "Chosen point" });
    fireEvent.click(within(chosen).getByRole("button", { name: "Start here" }));
    expect(history.present.edits.trim.start).toBe(24);
    expect(screen.queryByRole("group", { name: "Chosen point" })).toBeNull();
  });

  it("applies a chart point directly while picking, then stops picking", () => {
    render(<Harness initial={ride} />);
    sizeChart();
    fireEvent.click(screen.getByRole("button", { name: "Set end on map" }));
    expect(mode).toBe("pick-end");
    fireEvent.click(screen.getByTestId("trim-plot"), { clientX: 50 });
    expect(history.present.edits.trim.end).toBe(24);
    expect(mode).toBe("idle");
  });

  it("toggles picking on the map off again", () => {
    render(<Harness initial={ride} startMode="pick-start" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel setting the start" }));
    expect(mode).toBe("idle");
  });

  it("hides both ends for privacy, and says when the ride is too short", () => {
    render(<Harness initial={ride} />);
    fireEvent.click(screen.getByRole("button", { name: "500 m" }));
    expect(history.present.edits.trim).toEqual({ start: 5, end: 43 });
    expect(screen.getByText(/Hid 500 m at each end/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2.0 km" }));
    fireEvent.click(screen.getByRole("button", { name: "2.0 km" }));
    expect(screen.getByText("This ride is too short to hide that much.")).toBeInTheDocument();
    expect(history.past).toHaveLength(2);
  });

  it("tidies GPS wander in one tap", () => {
    // 30 fixes jittering about 11 m around one spot, then a ride north.
    const parked = Array.from({ length: 30 }, (_, i) => ({ lat: 11.6 + (i % 2) * 0.0001, lon: 76.1 + (i % 3) * 0.00001 }));
    render(<Harness initial={snapshotOf([...parked, ...line(30, { lat: 11.601, lon: 76.1 })])} />);
    fireEvent.click(screen.getByRole("button", { name: /Tidy the start/ }));
    expect(history.present.edits.trim.start).toBeGreaterThan(20);
    expect(history.past).toHaveLength(1);
  });

  it("works without height data", () => {
    render(<Harness initial={snapshotOf(line(11))} />);
    expect(screen.getByText(/no height data/)).toBeInTheDocument();
    press(start(), "ArrowRight");
    expect(history.present.edits.trim.start).toBe(1);
  });

  it("has no axe violations", async () => {
    const { container } = render(<Harness initial={ride} />);
    sizeChart();
    fireEvent.click(screen.getByTestId("trim-plot"), { clientX: 50 });
    fireEvent.click(screen.getByText("Show as table"));
    expect(await violations(container)).toEqual([]);
  });
});

describe("downsample", () => {
  it("keeps every peak and dip, and skips missing heights", () => {
    const n = 10_000;
    const cumKm = Float64Array.from({ length: n }, (_, i) => i / 100);
    const ele = Float32Array.from({ length: n }, (_, i) => (i === 4321 ? 3000 : i === 8765 ? -100 : i % 7 === 0 ? NaN : 500));
    const rows = downsample(cumKm, ele, 100);
    expect(rows.length).toBeLessThanOrEqual(100);
    expect(Math.max(...rows.map((r) => r.max))).toBe(3000);
    expect(Math.min(...rows.map((r) => r.min))).toBe(-100);
    expect(rows.every((r, i) => i === 0 || r.d > rows[i - 1]!.d)).toBe(true);
  });

  it("is empty without heights", () => {
    expect(downsample([0, 1], [NaN, NaN], 10)).toEqual([]);
  });
});
