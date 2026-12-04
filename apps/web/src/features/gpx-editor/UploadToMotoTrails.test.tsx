import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { line } from "@/lib/gpx/fixtures";
import { trackEditorAction } from "@/lib/analytics";
import { editorLinks } from "@/lib/gpx-editor-links";
import { violations } from "@/test-utils/axe";
import { HANDOFF_MAX_WAIT_MS } from "./handoff";
import { addPlace, hideEnds } from "./model/edits";
import { snapshotOf } from "./model/fixtures";
import type { Snapshot } from "./model/types";
import { UploadToMotoTrails } from "./UploadToMotoTrails";

vi.mock("@/lib/analytics", () => ({ trackEditorAction: vi.fn() }));

const links = editorLinks({ SITE_URL: "http://localhost:3000" });
const route = () => snapshotOf(line(60));
const trimmed = () => hideEnds(route(), { startKm: 0.5, endKm: 0.5 });
const home = (s: Snapshot) => addPlace(s, { lat: line(60)[0]!.lat, lon: line(60)[0]!.lon, name: "Home", snap: false });

function setup(snapshot: Snapshot, blocked = false) {
  const popup = { closed: false, postMessage: vi.fn() };
  const open = vi.spyOn(window, "open").mockReturnValue(blocked ? null : (popup as unknown as Window));
  const onNotice = vi.fn();
  const commit = vi.fn<(s: Snapshot) => void>();
  const rendered = render(<UploadToMotoTrails snapshot={snapshot} links={links} onNotice={onNotice} commit={commit} />);
  fireEvent.click(screen.getByRole("button", { name: "Upload to Moto Trails" }));
  const id = () => new URL(open.mock.calls.at(-1)![0] as string).searchParams.get("h")!;
  const post = async (type: string) =>
    act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: { type, v: 1, id: id() }, origin: links.mainOrigin, source: popup as unknown as Window }));
    });
  return { ...rendered, popup, open, onNotice, commit, post, sentGpx: () => popup.postMessage.mock.calls.at(-1)![0].gpx as string };
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("UploadToMotoTrails", () => {
  it("sends a trimmed route at once and reports its arrival", async () => {
    const { open, post, sentGpx, onNotice } = setup(trimmed());
    expect(open).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("Keep this tab open");
    await post("mt-gpx-ready");
    expect(sentGpx()).toContain("<trkpt");
    expect(sentGpx()).not.toContain("<time>");
    await post("mt-gpx-received");
    expect(onNotice).toHaveBeenCalledWith("Sent to Moto Trails. Carry on in the new tab.");
    expect(trackEditorAction).toHaveBeenCalledWith("handoff");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("blocks a route the server would refuse and says what to fix", () => {
    const { open } = setup(snapshotOf(line(3)));
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Not ready to upload yet" })).toHaveTextContent("needs at least 50 points or 500 m");
  });

  it("asks about untrimmed ends, and trims the editor and the upload in one tap", async () => {
    const { open, commit, container } = setup(route());
    expect(open).not.toHaveBeenCalled();
    expect(await violations(container)).toEqual([]);
    press("Trim 500 m each end");
    expect(open).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0]![0].edits.trim.start).toBeGreaterThan(0);
  });

  it("can upload untrimmed", () => {
    const { open, commit } = setup(route());
    press("Upload as is");
    expect(open).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
  });

  it("warns about a home beside a hidden end and leaves it out of the upload only", async () => {
    const snapshot = home(trimmed());
    const { open, post, sentGpx, commit, container } = setup(snapshot);
    expect(screen.getByRole("dialog")).toHaveTextContent("Home");
    expect(await violations(container)).toEqual([]);
    press("Leave it out of the upload");
    press("Upload");
    expect(open).toHaveBeenCalledOnce();
    await post("mt-gpx-ready");
    expect(sentGpx()).not.toContain("Home");
    expect(commit).not.toHaveBeenCalled();
    expect(snapshot.edits.places).toHaveLength(1);
  });

  it("stops before sending when trimming leaves a place behind", () => {
    const { open } = setup(home(route()));
    press("Trim 500 m each end");
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Leave it out of the upload" })).toBeInTheDocument();
  });

  it("offers a link that keeps the opener when the tab is blocked", () => {
    setup(trimmed(), true);
    const link = screen.getByRole("link", { name: "Open Moto Trails" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "opener");
    expect(link.getAttribute("href")).toContain(`${links.handoff}?h=`);
    expect(screen.getByRole("button", { name: "Download instead" })).toBeInTheDocument();
  });

  it("offers a download when nothing arrives", async () => {
    vi.useFakeTimers();
    const create = vi.fn(() => "blob:x");
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { onNotice } = setup(trimmed());
    await act(async () => void (await vi.advanceTimersByTimeAsync(HANDOFF_MAX_WAIT_MS)));
    expect(screen.getByRole("dialog", { name: "Moto Trails didn't receive the route" })).toBeInTheDocument();
    press("Download instead");
    expect(create).toHaveBeenCalled();
    expect(onNotice).toHaveBeenCalledWith("Saved Test-track.gpx. Add it on Submit a trail.");
  });
});
